import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-authn-basics',
  moduleId: 'l5-m09-authentication',
  title: 'Authentication fundamentals',
  minutes: 14,
  glossary: ['sd-session', 'sd-password-hashing', 'sd-jwt', 'sd-session-fixation'],
  objectives: [
    'Distinguish authentication (who are you?) from authorization (what may you do?), and 401 from 403',
    'Describe a password login flow that ends in a session cookie, and the cookie flags that protect it',
    'Issue, store (hashed) and verify API keys',
    'Compare secrets in constant time with crypto/subtle',
  ],
  skills: ['backend', 'security'],
  intro: md(
    "**Authentication** (authn) establishes who is calling. **Authorization** (authz, module 11) decides what that caller may do. Keep them separate in code and in status codes: **401 Unauthorized** means \"I don't know who you are\" (missing or bad credentials; send a `WWW-Authenticate` header), **403 Forbidden** means \"I know who you are, and you can't do this\".",
    "HTTP is stateless, so every request must carry proof of identity. Browsers usually carry a **session cookie** obtained by logging in with a password. Programs (scripts, other services) usually carry an **API key** or a **token** in the `Authorization` header. This lesson covers the building blocks shared by all of them: issuing unguessable secrets, storing only their hashes, comparing in constant time, and setting cookies safely.",
  ),
  analogy: md(
    "Authentication is the hotel front desk checking your passport and handing you a key card. Authorization is the key card opening your room but not the manager's office. The key card itself (the session cookie or API key) is a bearer credential: whoever holds it gets in, which is why it must be unguessable, hard to steal, and cheap to revoke.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Constant-time comparison (the idea behind subtle.ConstantTimeCompare)',
        code: go`
package main

import "fmt"

func equal(a, b []byte) bool {
	if len(a) != len(b) {
		return false
	}
	var v byte
	for i := range a {
		v |= a[i] ^ b[i]
	}
	return v == 0
}

func main() {
	fmt.Println(equal([]byte("k3y"), []byte("kay")))
}
`,
        steps: [
          { line: 17, note: '`main` compares a presented key `"k3y"` with the stored `"kay"`.', frames: [{ func: 'main', vars: [] }] },
          { line: 6, note: 'Lengths are compared first. Length is usually not secret (keys have a fixed format), so an early return here leaks nothing useful.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }] }] },
          { line: 9, note: '`v` accumulates differences. It starts at 0.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }, { name: 'v', type: 'byte', value: '0', changed: true }] }] },
          { line: 11, note: 'i = 0: `\'k\' ^ \'k\'` is 0, so `v` stays 0.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }, { name: 'v', type: 'byte', value: '0' }, { name: 'i', type: 'int', value: '0', changed: true }] }] },
          { line: 11, note: 'i = 1: `\'3\' ^ \'a\'` is 0x33 ^ 0x61 = 0x52 (82). `v` becomes 82. A naive `==` loop would **return here**, and the earlier return is measurable: it tells an attacker the first byte was right.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }, { name: 'v', type: 'byte', value: '82', changed: true }, { name: 'i', type: 'int', value: '1', changed: true }] }] },
          { line: 11, note: 'i = 2: the loop keeps going even though the answer is known. `\'y\' ^ \'y\'` is 0; OR-ing keeps `v` at 82. Every byte is always visited, so the time doesn\'t depend on where the first difference is.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }, { name: 'v', type: 'byte', value: '82' }, { name: 'i', type: 'int', value: '2', changed: true }] }] },
          { line: 13, note: '`v == 0` only if every byte matched. Here it is 82, so the result is `false`.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [{ name: 'a', type: '[]byte', value: '[107 51 121]' }, { name: 'b', type: '[]byte', value: '[107 97 121]' }, { name: 'v', type: 'byte', value: '82' }] }] },
          { line: 17, note: '`equal` returned false and `main` prints it.', frames: [{ func: 'main', vars: [] }], output: 'false\n' },
        ],
      },
    },
    caption: md(
      "Step through a comparison that never exits early. This is the idea behind `crypto/subtle.ConstantTimeCompare`; in real code call that function (it also returns 0 immediately for different lengths) rather than writing your own, since compilers can be clever.",
    ),
  },
  internals: md(
    "### Timing attacks and crypto/subtle",
    "`==` on strings (and `bytes.Equal`) may stop at the first differing byte. When the secret is compared directly with attacker input, the response time leaks how many leading bytes were right, and an attacker can recover the secret byte by byte with enough measurements. `subtle.ConstantTimeCompare(x, y []byte) int` returns 1 if equal and takes time that depends only on the length. It returns 0 immediately if the lengths differ, so compare fixed-length values, for example two SHA-256 digests.",
    "### Unguessable secrets",
    "Session IDs, API keys and reset tokens must come from `crypto/rand`, never `math/rand`. Go 1.24 added `rand.Text()`, which returns a base32 string with at least 128 bits of randomness, a ready-made token. Alternatively read 32 bytes with `rand.Read` and encode them with `base64.RawURLEncoding`.",
    "### Store hashes, not secrets",
    "Treat API keys like passwords: show the key to the user once, store only `sha256(key)`. A leaked database then doesn't leak working keys. Because API keys are long random strings, a fast hash like SHA-256 is enough. **Passwords** are short and guessable, so they need a slow, salted hash (bcrypt, scrypt, argon2id), covered in the password-hashing module. Prefix keys (`sk_live_...`) so leaked keys are easy to spot by secret scanners.",
    "### Cookies for browser sessions",
    "After a successful login the server creates a session and sets a cookie. The flags matter:",
    "- `HttpOnly`: JavaScript can't read it, so an XSS bug can't simply exfiltrate it.\n- `Secure`: sent only over HTTPS.\n- `SameSite=Lax` (or `Strict`): not sent on cross-site subrequests and POSTs, a strong CSRF mitigation. A \"site\" includes sibling subdomains, though, so for state-changing endpoints pair it with `http.CrossOriginProtection` (see [Essential middleware](/lesson/l5-middleware-essentials)).\n- `Path=/`, a bounded `Max-Age`, and no `Domain` unless subdomains need it. The `__Host-` name prefix makes browsers enforce `Secure`, `Path=/` and no `Domain`.",
    "In Go, build an `http.Cookie` and call `http.SetCookie(w, c)`; read it back with `r.Cookie(name)`.",
  ),
  deepDive: md(
    "### The login flow",
    "1. `POST /login` with credentials over HTTPS.\n2. Look up the user; verify the password hash (`bcrypt.CompareHashAndPassword` compares in constant time; with `x/crypto/argon2`, which only derives keys, compare the derived key with `subtle.ConstantTimeCompare` yourself). Return the **same** error and similar timing for \"no such user\" and \"wrong password\", so attackers can't enumerate accounts.\n3. Rate-limit attempts per account and per IP.\n4. Create a **new** session ID (never reuse one from before login, which prevents session fixation) and set the cookie.\n5. Logout deletes the session server-side and expires the cookie (`MaxAge: -1`).",
    "### Basic auth",
    "`r.BasicAuth()` parses `Authorization: Basic base64(user:pass)`. It's acceptable for internal tools over HTTPS, compared in constant time, but it sends the password on every request and browsers cache it; prefer sessions or tokens for real users.",
    fence(`user, pass, ok := r.BasicAuth()
// Hash to fixed-length digests and evaluate both comparisons (no ||
// short-circuit), so timing reveals neither lengths nor which part was wrong.
uh, ph := sha256.Sum256([]byte(user)), sha256.Sum256([]byte(pass))
wu, wp := sha256.Sum256([]byte(wantUser)), sha256.Sum256([]byte(wantPass))
userOK := subtle.ConstantTimeCompare(uh[:], wu[:])
passOK := subtle.ConstantTimeCompare(ph[:], wp[:])
if !ok || userOK&passOK != 1 {
	w.Header().Set("WWW-Authenticate", ´Basic realm="admin"´)
	http.Error(w, "unauthorized", http.StatusUnauthorized)
	return
}`.replace(/´/g, '`')),
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

type apiKey struct {
	client string
	hash   [32]byte // sha256 of the key; the key itself is never stored
}

var keys = []apiKey{
	{client: "billing-svc", hash: sha256.Sum256([]byte("sk_live_4f9a2c"))},
}

func authenticate(r *http.Request) (string, bool) {
	scheme, key, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || key == "" {
		return "", false
	}
	sum := sha256.Sum256([]byte(key))
	for _, k := range keys {
		if subtle.ConstantTimeCompare(sum[:], k.hash[:]) == 1 {
			return k.client, true
		}
	}
	return "", false
}

func report(w http.ResponseWriter, r *http.Request) {
	client, ok := authenticate(r)
	if !ok {
		w.Header().Set("WWW-Authenticate", ´Bearer realm="api"´)
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	fmt.Fprintf(w, "report for %s", client)
}

func login(w http.ResponseWriter, r *http.Request) {
	// (password verification omitted; see the password hashing module)
	http.SetCookie(w, &http.Cookie{
		Name:     "__Host-sid",
		Value:    "session-id-from-crypto-rand",
		Path:     "/",
		MaxAge:   3600,
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	})
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	for _, auth := range []string{"", "Bearer wrong", "bearer sk_live_4f9a2c"} {
		req := httptest.NewRequest("GET", "/report", nil)
		if auth != "" {
			req.Header.Set("Authorization", auth)
		}
		rec := httptest.NewRecorder()
		report(rec, req)
		fmt.Printf("%d %q %s\n", rec.Code, strings.TrimSpace(rec.Body.String()), rec.Header().Get("WWW-Authenticate"))
	}

	rec := httptest.NewRecorder()
	login(rec, httptest.NewRequest("POST", "/login", nil))
	fmt.Println(rec.Code, rec.Header().Get("Set-Cookie"))
}
`,
    expectedOutput: `401 "unauthorized" Bearer realm="api"
401 "unauthorized" Bearer realm="api"
200 "report for billing-svc"
204 __Host-sid=session-id-from-crypto-rand; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax`,
  },
  walkthrough: [
    { lines: [12, 19], text: "The server stores only SHA-256 digests of issued keys, with the client they belong to. In production these rows live in a database." },
    { lines: [21, 25], text: "Parse `Authorization: Bearer <key>`. `strings.Cut` splits at the first space; the scheme is case-insensitive per the HTTP spec, hence `EqualFold`." },
    { lines: [26, 33], text: "Hash the presented key and compare digests with `subtle.ConstantTimeCompare`. Both sides are 32 bytes, so timing reveals nothing about which bytes matched." },
    { lines: [35, 43], text: "Failure is **401** with a `WWW-Authenticate` challenge telling the client which scheme to use. Success passes the identified client on to the real work." },
    { lines: [45, 57], text: "After a (simulated) login, the session cookie gets every protective flag. The `__Host-` prefix makes browsers reject the cookie unless it's `Secure`, `Path=/` and has no `Domain`." },
    { lines: [59, 72], text: "No header and a wrong key both get 401; a valid key with a lowercase scheme authenticates. `Set-Cookie` shows how the flags are serialized." },
  ],
  mistakes: [
    {
      title: 'Comparing secrets with ==',
      wrong: go`
if r.Header.Get("X-Api-Key") == os.Getenv("API_KEY") {
	// ...
}`,
      right: go`
got := sha256.Sum256([]byte(r.Header.Get("X-Api-Key")))
want := sha256.Sum256([]byte(os.Getenv("API_KEY")))
if subtle.ConstantTimeCompare(got[:], want[:]) == 1 {
	// ...
}`,
      explanation: "String equality can return as soon as a byte differs, leaking the matching prefix length through timing. Hashing both sides to fixed-length digests and comparing in constant time removes the signal (and the length difference).",
    },
    {
      title: 'Generating tokens with math/rand',
      wrong: go`
token := fmt.Sprintf("%x", mathrand.Int63()) // predictable`,
      right: go`
token := rand.Text() // crypto/rand, Go 1.24+: at least 128 bits of entropy`,
      explanation: "`math/rand` (and `math/rand/v2`) generators are not designed to be unpredictable to an attacker. Every security token must come from `crypto/rand`.",
    },
    {
      title: 'A session cookie without protective flags',
      wrong: go`
http.SetCookie(w, &http.Cookie{Name: "sid", Value: id})`,
      right: go`
http.SetCookie(w, &http.Cookie{
	Name: "__Host-sid", Value: id, Path: "/", MaxAge: 3600,
	HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode,
})`,
      explanation: "Without `HttpOnly` any XSS can read the session; without `Secure` it travels over plain HTTP; without `SameSite` it rides along on cross-site requests (CSRF). Default to all three.",
    },
    {
      title: 'Using 403 for missing credentials',
      explanation: "401 means the client hasn't proven who it is and should authenticate (with a `WWW-Authenticate` header). 403 means identity is known but access is denied, and re-authenticating won't help. Mixing them up confuses clients that auto-refresh tokens on 401.",
    },
  ],
  bestPractices: [
    "Separate authentication (middleware that identifies the caller) from authorization (checks on what they may do).",
    "Generate every token and session ID with `crypto/rand` (`rand.Text()` in Go 1.24+).",
    "Store hashes of API keys and slow hashes of passwords; never the secrets themselves.",
    "Compare secrets with `crypto/subtle.ConstantTimeCompare` on fixed-length values.",
    "Set session cookies with `HttpOnly`, `Secure`, `SameSite`, `Path=/` and a bounded lifetime; consider the `__Host-` prefix.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A request has a valid token for user Ada, who tries to delete Bob\'s account. Which status?',
      options: ['401 Unauthorized', '403 Forbidden', '404 Not Found', '400 Bad Request'],
      answer: 1,
      explanation: "Authentication succeeded (we know it's Ada), authorization failed: 403. (Some APIs return 404 to avoid revealing that the resource exists; that's the authorization module's topic.)",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"crypto/subtle"
	"fmt"
)

func main() {
	fmt.Println(subtle.ConstantTimeCompare([]byte("secret"), []byte("secret")))
	fmt.Println(subtle.ConstantTimeCompare([]byte("secret"), []byte("secreT")))
	fmt.Println(subtle.ConstantTimeCompare([]byte("secret"), []byte("secret!")))
}
`,
      answer: `1
0
0`,
      explanation: "It returns an `int`: 1 for equal, 0 otherwise. Different lengths return 0 immediately, which is why you compare fixed-length digests when length itself could be sensitive.",
    },
    {
      kind: 'mcq',
      prompt: 'Which cookie attribute stops JavaScript running on your page from reading the session cookie?',
      options: ['Secure', 'SameSite=Strict', 'HttpOnly', 'Path=/'],
      answer: 2,
      explanation: "`HttpOnly` hides the cookie from `document.cookie`. `Secure` restricts it to HTTPS; `SameSite` controls cross-site sending.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line makes these password-reset tokens guessable?',
      code: go`
import (
	"encoding/hex"
	"math/rand/v2"
)

func newResetToken() string {
	b := make([]byte, 16)
	for i := range b {
		b[i] = byte(rand.IntN(256))
	}
	return hex.EncodeToString(b)
}`,
      bugLines: [3],
      explanation: "`math/rand/v2` is not a cryptographically secure source for tokens an attacker must not predict. Import `crypto/rand` and use `rand.Text()` or `rand.Read(b)`.",
    },
  ],
  exercises: [
    {
      id: 'l5-authn-basics-ex1',
      title: 'API key authentication',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `authenticate(r *http.Request, keys []apiKey) (client string, ok bool)`:",
        "- Accept `Authorization: Bearer <key>`; the scheme is case-insensitive. Anything else (missing header, other scheme, empty key) fails.\n- Hash the key with SHA-256 and compare it to each stored `hash` with `crypto/subtle.ConstantTimeCompare`.\n- Return the matching `client` and `true`, or `\"\", false`.",
        "Then make `handler` respond **401** with header `WWW-Authenticate: Bearer` when authentication fails, and `hello <client>` otherwise.",
      ),
      starter: go`
package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
)

type apiKey struct {
	client string
	hash   [32]byte
}

func authenticate(r *http.Request, keys []apiKey) (string, bool) {
	// TODO
	return "", false
}

func handler(keys []apiKey) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		client, _ := authenticate(r, keys)
		// TODO: 401 with WWW-Authenticate when not authenticated
		fmt.Fprint(w, "hello ", client)
	}
}

func main() {
	keys := []apiKey{{client: "cli", hash: sha256.Sum256([]byte("k1"))}}
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Authorization", "Bearer k1")
	rec := httptest.NewRecorder()
	handler(keys)(rec, req)
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      solution: go`
package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

type apiKey struct {
	client string
	hash   [32]byte
}

func authenticate(r *http.Request, keys []apiKey) (string, bool) {
	scheme, key, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || key == "" {
		return "", false
	}
	sum := sha256.Sum256([]byte(key))
	for _, k := range keys {
		if subtle.ConstantTimeCompare(sum[:], k.hash[:]) == 1 {
			return k.client, true
		}
	}
	return "", false
}

func handler(keys []apiKey) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		client, ok := authenticate(r, keys)
		if !ok {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		fmt.Fprint(w, "hello ", client)
	}
}

func main() {
	keys := []apiKey{{client: "cli", hash: sha256.Sum256([]byte("k1"))}}
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Authorization", "Bearer k1")
	rec := httptest.NewRecorder()
	handler(keys)(rec, req)
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "`scheme, key, ok := strings.Cut(header, \" \")` splits once; check `strings.EqualFold(scheme, \"Bearer\")`.",
        "`sum := sha256.Sum256([]byte(key))` gives a `[32]byte`; slice both arrays with `[:]` for `ConstantTimeCompare`.",
        "In the handler, set the `WWW-Authenticate` header **before** `http.Error`, then `return`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"crypto/sha256"
	"net/http/httptest"
	"testing"
)

var testKeys = []apiKey{
	{client: "alpha", hash: sha256.Sum256([]byte("key-a"))},
	{client: "beta", hash: sha256.Sum256([]byte("key-b"))},
}

func TestAuthenticate(t *testing.T) {
	cases := []struct {
		header, client string
		ok             bool
	}{
		{"Bearer key-a", "alpha", true},
		{"bearer key-b", "beta", true},
		{"BEARER key-b", "beta", true},
		{"", "", false},
		{"Bearer", "", false},
		{"Bearer ", "", false},
		{"Basic key-a", "", false},
		{"Bearer key-c", "", false},
		{"Bearer key-a ", "", false},
	}
	for _, c := range cases {
		req := httptest.NewRequest("GET", "/", nil)
		if c.header != "" {
			req.Header.Set("Authorization", c.header)
		}
		client, ok := authenticate(req, testKeys)
		if client != c.client || ok != c.ok {
			t.Errorf("%q: got (%q, %v), want (%q, %v)", c.header, client, ok, c.client, c.ok)
		}
	}
}

func TestHandler(t *testing.T) {
	rec := httptest.NewRecorder()
	handler(testKeys)(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != 401 || rec.Header().Get("WWW-Authenticate") != "Bearer" {
		t.Fatalf("no credentials: got %d, WWW-Authenticate %q", rec.Code, rec.Header().Get("WWW-Authenticate"))
	}
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Authorization", "Bearer key-b")
	rec = httptest.NewRecorder()
	handler(testKeys)(rec, req)
	if rec.Code != 200 || rec.Body.String() != "hello beta" {
		t.Fatalf("valid key: got %d %q", rec.Code, rec.Body.String())
	}
}
`,
      },
      expectedOutputDescription: 'Only well-formed Bearer headers with a known key authenticate; failures get 401 with WWW-Authenticate.',
    },
  ],
  summary: [
    'Authentication identifies the caller (401 when it fails); authorization decides access (403).',
    'Generate tokens with crypto/rand; store only hashes of API keys and slow hashes of passwords.',
    'Compare secrets with subtle.ConstantTimeCompare on fixed-length values to avoid timing leaks.',
    'Session cookies need HttpOnly, Secure, SameSite, Path and a bounded lifetime.',
    'Issue a fresh session ID at login and invalidate it server-side at logout.',
  ],
  furtherReading: [
    { title: 'crypto/subtle: ConstantTimeCompare', url: 'https://pkg.go.dev/crypto/subtle#ConstantTimeCompare', kind: 'package' },
    { title: 'crypto/rand: Text', url: 'https://pkg.go.dev/crypto/rand#Text', kind: 'package' },
    { title: 'net/http: Cookie', url: 'https://pkg.go.dev/net/http#Cookie', kind: 'package' },
    { title: 'OWASP Session Management Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html', kind: 'official' },
    { title: 'MDN: Set-Cookie', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'Authentication turns a secret the caller holds into an identity the server trusts. Every design choice is about one secret\'s life: how it is made (unguessable), stored (only a hash), carried (protected cookie or header), compared (constant time) and ended (expiry, logout).',
    questions: [
      'What secret proves who this caller is, and how was it generated?',
      'If my database leaked tomorrow, could anyone use what is stored in it?',
      'How does the secret travel, and what can read it on the way (JavaScript, logs, proxies)?',
      'How does it expire, and can I revoke it right now?',
      'Is this failure "I do not know you" (401) or "I know you, but no" (403)?',
    ],
    approach: [
      'Name the credential types you accept (password then session, API key, token) and treat each one separately.',
      'For each, walk its lifecycle: issue, store, present, verify, expire, revoke.',
      'Check generation uses crypto/rand and storage keeps only hashes.',
      'Check every comparison of a secret uses crypto/subtle or hmac.Equal.',
      'Check every cookie carrying a secret has HttpOnly, Secure, SameSite and a bounded lifetime.',
    ],
    rulesOfThumb: [
      'Store the hash of an API key, not the key; a fast hash like SHA-256 is fine for long random keys, never for passwords.',
      'Rotate the session ID at every privilege change, especially login.',
      'Do not invent schemes; use well-known patterns and the standard library primitives.',
    ],
    misconceptions: [
      {
        myth: 'HTTPS makes the rest of the credential handling less important.',
        reality: 'HTTPS protects the secret in transit only; leaked databases, logs, XSS and session fixation are untouched by it.',
      },
      {
        myth: '401 and 403 mean the same thing.',
        reality: '401 means the server does not know who you are; 403 means it knows and refuses.',
      },
    ],
    models: ['think-like-an-attacker', 'blast-radius', 'invariants-first'],
  },
}
