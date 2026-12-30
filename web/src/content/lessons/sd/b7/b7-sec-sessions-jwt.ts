import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// DEMO ONLY: a real key is >= 32 random bytes loaded from a secret store.
var key = []byte("demo-only-hs256-key-do-not-reuse!")

var b64 = base64.RawURLEncoding // JWTs use base64url without padding

// ---- Server-side sessions: the cookie holds only an opaque ID ----

type Session struct {
	UserID  string
	Expires time.Time
}

type Store map[string]Session // in production: Redis or a database table

func (s Store) Get(id string, now time.Time) (Session, bool) {
	sess, ok := s[id]
	if !ok || !now.Before(sess.Expires) {
		return Session{}, false
	}
	return sess, true
}

// ---- JWT (HS256): the token itself carries the claims ----

type Claims struct {
	Iss string \`json:"iss"\`
	Sub string \`json:"sub"\`
	Aud string \`json:"aud"\`
	Exp int64  \`json:"exp"\`
	Jti string \`json:"jti"\`
}

func mac(signingInput string) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(signingInput))
	return m.Sum(nil)
}

func Sign(c Claims) string {
	body, _ := json.Marshal(c)
	in := b64.EncodeToString([]byte(\`{"alg":"HS256","typ":"JWT"}\`)) + "." + b64.EncodeToString(body)
	return in + "." + b64.EncodeToString(mac(in))
}

var (
	ErrMalformed = errors.New("malformed token")
	ErrAlg       = errors.New("unexpected alg")
	ErrSignature = errors.New("bad signature")
	ErrExpired   = errors.New("token expired")
)

func Verify(tok string, now time.Time) (Claims, error) {
	var c Claims
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return c, ErrMalformed
	}
	var hdr struct {
		Alg string \`json:"alg"\`
	}
	if h, err := b64.DecodeString(parts[0]); err != nil || json.Unmarshal(h, &hdr) != nil {
		return c, ErrMalformed
	}
	if hdr.Alg != "HS256" { // pinned by the server, never chosen by the token
		return c, fmt.Errorf("%w %q", ErrAlg, hdr.Alg)
	}
	sig, err := b64.DecodeString(parts[2])
	if err != nil || !hmac.Equal(sig, mac(parts[0]+"."+parts[1])) {
		return c, ErrSignature
	}
	body, err := b64.DecodeString(parts[1])
	if err != nil || json.Unmarshal(body, &c) != nil {
		return c, ErrMalformed
	}
	if now.Unix() >= c.Exp {
		return c, ErrExpired
	}
	return c, nil
}

func main() {
	now := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC) // injected clock

	// 1. Session: look up, then revoke by deleting one row.
	store := Store{}
	id := "demo-session-id" // real: crypto/rand.Text(), at least 128 bits
	store[id] = Session{UserID: "alice", Expires: now.Add(30 * time.Minute)}
	s, ok := store.Get(id, now)
	fmt.Println("session:", s.UserID, ok)
	delete(store, id) // logout
	_, ok = store.Get(id, now)
	fmt.Println("session after logout:", ok)

	// 2. JWT: anyone can read the payload; only the key holder can sign it.
	tok := Sign(Claims{Iss: "https://auth.example.com", Sub: "alice", Aud: "orders-api",
		Exp: now.Add(15 * time.Minute).Unix(), Jti: "t-001"})
	parts := strings.Split(tok, ".")
	payload, _ := b64.DecodeString(parts[1])
	fmt.Println("payload:", string(payload))
	c, err := Verify(tok, now)
	fmt.Println("verify:", c.Sub, err)

	// 3. Attacks the verifier must reject.
	forgedBody, _ := json.Marshal(Claims{Iss: c.Iss, Sub: "admin", Aud: c.Aud, Exp: c.Exp, Jti: c.Jti})
	_, err = Verify(parts[0]+"."+b64.EncodeToString(forgedBody)+"."+parts[2], now)
	fmt.Println("edited payload:", err)
	_, err = Verify(b64.EncodeToString([]byte(\`{"alg":"none"}\`))+"."+parts[1]+".", now)
	fmt.Println("alg none:", err)

	// 4. "Logout" cannot recall a JWT: it stays valid until exp.
	_, err = Verify(tok, now.Add(14*time.Minute))
	fmt.Println("14 min later:", err)
	_, err = Verify(tok, now.Add(15*time.Minute))
	fmt.Println("15 min later:", err)
}
`

const cookieStarter = `package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Sign returns "<userID>|<expiresUnix>.<base64url(HMAC-SHA256(key, payload))>"
// where payload is "<userID>|<expiresUnix>". User IDs never contain "|".
func Sign(userID string, expires time.Time, key []byte) string {
	payload := userID + "|" + strconv.FormatInt(expires.Unix(), 10)
	m := hmac.New(sha256.New, key)
	m.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// Verify returns the user ID and true only if cookie was produced by Sign
// with this key and has not expired at now (expired when now >= expires).
func Verify(cookie string, key []byte, now time.Time) (string, bool) {
	// TODO: split off the signature after the LAST ".", decode it, recompute
	// the HMAC over the payload and compare with hmac.Equal. Only then parse
	// the payload and check the expiry.
	userID, _, _ := strings.Cut(cookie, "|")
	return userID, true
}

func main() {
	key := []byte("demo-only-cookie-key-0123456789ab")
	now := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	c := Sign("alice", now.Add(time.Hour), key)
	fmt.Println(Verify(c, key, now))
	fmt.Println(Verify("admin"+c[len("alice"):], key, now))
}
`

const cookieSolution = `package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Sign returns "<userID>|<expiresUnix>.<base64url(HMAC-SHA256(key, payload))>"
// where payload is "<userID>|<expiresUnix>". User IDs never contain "|".
func Sign(userID string, expires time.Time, key []byte) string {
	payload := userID + "|" + strconv.FormatInt(expires.Unix(), 10)
	m := hmac.New(sha256.New, key)
	m.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// Verify returns the user ID and true only if cookie was produced by Sign
// with this key and has not expired at now (expired when now >= expires).
func Verify(cookie string, key []byte, now time.Time) (string, bool) {
	i := strings.LastIndexByte(cookie, '.')
	if i < 0 {
		return "", false
	}
	payload, sigText := cookie[:i], cookie[i+1:]
	sig, err := base64.RawURLEncoding.DecodeString(sigText)
	if err != nil {
		return "", false
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte(payload))
	if !hmac.Equal(sig, m.Sum(nil)) { // constant time; never bytes.Equal or ==
		return "", false
	}
	// The payload is authentic from here on; parse it.
	userID, expText, ok := strings.Cut(payload, "|")
	if !ok {
		return "", false
	}
	exp, err := strconv.ParseInt(expText, 10, 64)
	if err != nil || now.Unix() >= exp {
		return "", false
	}
	return userID, true
}

func main() {
	key := []byte("demo-only-cookie-key-0123456789ab")
	now := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	c := Sign("alice", now.Add(time.Hour), key)
	fmt.Println(Verify(c, key, now))
	fmt.Println(Verify("admin"+c[len("alice"):], key, now))
}
`

const cookieTest = `package main

import (
	"strings"
	"testing"
	"time"
)

var (
	testKey = []byte("demo-only-cookie-key-0123456789ab")
	t0      = time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
)

func TestValidCookie(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), testKey)
	if u, ok := Verify(c, testKey, t0); !ok || u != "alice" {
		t.Fatalf("Verify(valid) = %q, %v; want \\"alice\\", true", u, ok)
	}
}

func TestTamperedUserRejected(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), testKey)
	forged := "admin" + c[len("alice"):]
	if u, ok := Verify(forged, testKey, t0); ok {
		t.Fatalf("Verify accepted a cookie whose user was edited to %q", u)
	}
}

func TestTamperedExpiryRejected(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), testKey)
	forged := strings.Replace(c, "|", "|9", 1) // push the expiry far into the future
	if _, ok := Verify(forged, testKey, t0); ok {
		t.Fatal("Verify accepted a cookie whose expiry was edited")
	}
}

func TestWrongKeyRejected(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), []byte("another-key-another-key-another!!"))
	if _, ok := Verify(c, testKey, t0); ok {
		t.Fatal("Verify accepted a cookie signed with a different key")
	}
}

func TestBadSignatureRejected(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), testKey)
	i := strings.LastIndexByte(c, '.')
	for _, bad := range []string{c[:i], c[:i] + ".", c[:i] + ".!!!", c[:len(c)-4], "", "alice"} {
		if _, ok := Verify(bad, testKey, t0); ok {
			t.Fatalf("Verify(%q) = true, want false", bad)
		}
	}
}

func TestExpiry(t *testing.T) {
	c := Sign("alice", t0.Add(time.Hour), testKey)
	if _, ok := Verify(c, testKey, t0.Add(59*time.Minute)); !ok {
		t.Fatal("cookie rejected one minute before it expires")
	}
	if _, ok := Verify(c, testKey, t0.Add(time.Hour)); ok {
		t.Fatal("cookie accepted at its expiry time (now >= expires must fail)")
	}
}
`

const rotateStarter = `package main

import (
	"errors"
	"fmt"
	"strconv"
)

var (
	ErrInvalid = errors.New("invalid refresh token")
	ErrReuse   = errors.New("refresh token reuse detected")
)

type entry struct {
	family string // all tokens descending from one login share a family
	userID string
	used   bool
}

type Store struct {
	next    func() string // injected token generator (crypto/rand in production)
	tokens  map[string]*entry
	revoked map[string]bool // revoked families
}

func NewStore(next func() string) *Store {
	return &Store{next: next, tokens: map[string]*entry{}, revoked: map[string]bool{}}
}

// Issue starts a new family at login and returns its first refresh token.
func (s *Store) Issue(userID string) string {
	tok := s.next()
	s.tokens[tok] = &entry{family: tok, userID: userID}
	return tok
}

// Rotate exchanges a refresh token for a new one in the same family.
//   - unknown token, or a token whose family is revoked: ErrInvalid
//   - a token that was already used: revoke its whole family, return ErrReuse
//   - otherwise: mark it used and return a fresh token in the same family
func (s *Store) Rotate(tok string) (string, error) {
	// TODO
	return "", errors.New("not implemented")
}

func main() {
	n := 0
	s := NewStore(func() string { n++; return "rt-" + strconv.Itoa(n) })
	t1 := s.Issue("alice")
	t2, err := s.Rotate(t1)
	fmt.Println(t2, err)
	_, err = s.Rotate(t1) // stolen copy of t1 replayed
	fmt.Println(err)
	_, err = s.Rotate(t2)
	fmt.Println(err)
}
`

const rotateSolution = `package main

import (
	"errors"
	"fmt"
	"strconv"
)

var (
	ErrInvalid = errors.New("invalid refresh token")
	ErrReuse   = errors.New("refresh token reuse detected")
)

type entry struct {
	family string // all tokens descending from one login share a family
	userID string
	used   bool
}

type Store struct {
	next    func() string // injected token generator (crypto/rand in production)
	tokens  map[string]*entry
	revoked map[string]bool // revoked families
}

func NewStore(next func() string) *Store {
	return &Store{next: next, tokens: map[string]*entry{}, revoked: map[string]bool{}}
}

// Issue starts a new family at login and returns its first refresh token.
func (s *Store) Issue(userID string) string {
	tok := s.next()
	s.tokens[tok] = &entry{family: tok, userID: userID}
	return tok
}

// Rotate exchanges a refresh token for a new one in the same family.
//   - unknown token, or a token whose family is revoked: ErrInvalid
//   - a token that was already used: revoke its whole family, return ErrReuse
//   - otherwise: mark it used and return a fresh token in the same family
func (s *Store) Rotate(tok string) (string, error) {
	e, ok := s.tokens[tok]
	if !ok || s.revoked[e.family] {
		return "", ErrInvalid
	}
	if e.used {
		s.revoked[e.family] = true // attacker and victim both lose the session
		return "", ErrReuse
	}
	e.used = true
	nt := s.next()
	s.tokens[nt] = &entry{family: e.family, userID: e.userID}
	return nt, nil
}

func main() {
	n := 0
	s := NewStore(func() string { n++; return "rt-" + strconv.Itoa(n) })
	t1 := s.Issue("alice")
	t2, err := s.Rotate(t1)
	fmt.Println(t2, err)
	_, err = s.Rotate(t1) // stolen copy of t1 replayed
	fmt.Println(err)
	_, err = s.Rotate(t2)
	fmt.Println(err)
}
`

const rotateTest = `package main

import (
	"errors"
	"strconv"
	"testing"
)

func newTestStore() *Store {
	n := 0
	return NewStore(func() string { n++; return "rt-" + strconv.Itoa(n) })
}

func TestRotationChain(t *testing.T) {
	s := newTestStore()
	tok := s.Issue("alice")
	for i := range 3 {
		nt, err := s.Rotate(tok)
		if err != nil {
			t.Fatalf("rotation %d: unexpected error %v", i+1, err)
		}
		if nt == tok || nt == "" {
			t.Fatalf("rotation %d returned %q; want a new token", i+1, nt)
		}
		tok = nt
	}
}

func TestUnknownToken(t *testing.T) {
	s := newTestStore()
	s.Issue("alice")
	if _, err := s.Rotate("forged"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("Rotate(unknown) error = %v, want ErrInvalid", err)
	}
}

func TestReuseRevokesFamily(t *testing.T) {
	s := newTestStore()
	t1 := s.Issue("alice")
	t2, err := s.Rotate(t1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Rotate(t1); !errors.Is(err, ErrReuse) {
		t.Fatalf("replaying a used token: error = %v, want ErrReuse", err)
	}
	if _, err := s.Rotate(t2); !errors.Is(err, ErrInvalid) {
		t.Fatalf("newest token after reuse: error = %v, want ErrInvalid (family revoked)", err)
	}
	if _, err := s.Rotate(t1); !errors.Is(err, ErrInvalid) {
		t.Fatalf("used token in a revoked family: error = %v, want ErrInvalid", err)
	}
}

func TestOtherFamiliesUnaffected(t *testing.T) {
	s := newTestStore()
	a1 := s.Issue("alice")
	b1 := s.Issue("bob")
	if _, err := s.Rotate(a1); err != nil {
		t.Fatal(err)
	}
	s.Rotate(a1) // reuse: revokes alice's family only
	if _, err := s.Rotate(b1); err != nil {
		t.Fatalf("bob's token was affected by alice's revocation: %v", err)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-sec-sessions-jwt',
  moduleId: 'b7-m5-identity',
  title: 'Sessions vs JWTs',
  minutes: 24,
  objectives: [
    'Separate authentication (who are you?) from authorization (what may you do?) and say where each happens',
    'Explain how server-side sessions and self-contained JWTs work, and what each costs in revocation, size and infrastructure',
    'Verify a JWT safely: pinned algorithm, constant-time signature check, then exp, iss and aud',
    'Set session cookies with HttpOnly, Secure and SameSite, and rotate the session ID on login',
    'Use short-lived access tokens with rotating refresh tokens and reuse detection',
  ],
  skills: ['security', 'backend'],
  intro: md(
    "After a user logs in, every later request has to answer one question cheaply: **who is this?** HTTP is stateless, so the browser or client must present something on each request. That something is either a **session ID**, an opaque random string that points at state the server keeps, or a **token**, usually a **JSON Web Token (JWT)**, that carries the claims itself and is trusted because of a signature.",
    "Both are bearer credentials: whoever holds one is treated as the user. So the real design questions are how you **revoke** one (logout, a stolen laptop, a fired employee), how **big** it is on every request, how it is **stored** in the client, and what infrastructure each needs. Neither is better in general. Sessions are the simple, safe default for a browser talking to its own backend; JWTs fit when many independent services or third parties must check identity without calling a central store.",
    "First, keep two words apart. **Authentication (authn)** establishes identity: password plus a second factor, a passkey, an SSO login. **Authorization (authz)** decides what that identity may do, and is covered in the authorization-models lesson. A session or JWT is the *result* of authentication that later requests carry.",
  ),
  analogy: md(
    "A **session** is a coat-check ticket: the ticket is a meaningless number, and the cloakroom keeps your coat. Losing the ticket is fixable: the attendant can cancel that number. A **JWT** is a signed festival wristband: the guards at every stage can check it without radioing the box office, because the hologram cannot be forged. But once it is on someone's wrist, you cannot take it back before it expires, unless every guard carries a list of cancelled wristbands, and then you have rebuilt the box office.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['POST /login', 'GET /orders/{id}', 'POST /logout'], middleware: ['logging', 'auth'] } },
    caption: md(
      "Simulation (model). A request passes through the middleware chain before reaching the handler. The `auth` middleware is where the credential is checked: with sessions it looks the cookie's ID up in a store; with JWTs it verifies the signature and claims locally. Either way it attaches the identity to the request context, and the handler then makes the authorization decision.",
    ),
  },
  internals: md(
    "### Server-side sessions",
    "- At login the server creates a random **session ID** (at least 128 bits from a CSPRNG; in Go, `crypto/rand.Text()` returns such a string), stores `{user, expiry, ...}` under it in Redis or a database, and sends the ID in a cookie.\n- Each request: read the cookie, look up the ID, check expiry. **Logout or revocation is a delete.** Changing a user's role takes effect on the next request.\n- The cookie is small (tens of bytes). The cost is a store lookup per request and a store that must be available.\n- **Rotate the ID at login** (and on privilege change). Reusing a pre-login ID enables *session fixation*: an attacker plants a known ID, the victim logs in with it, and the attacker now holds an authenticated session (OWASP Session Management Cheat Sheet).",
    "### Cookie attributes (RFC 6265 plus SameSite)",
    "- `HttpOnly`: page JavaScript cannot read the cookie, so an XSS bug cannot simply copy it out.\n- `Secure`: only sent over HTTPS.\n- `SameSite=Lax` (or `Strict`): the browser does not attach the cookie to most cross-site subrequests, which blocks most CSRF. It is defence in depth, not a replacement for CSRF tokens on state-changing endpoints when you need full protection.\n- `Path=/`, no `Domain` (host-only), and either a `Max-Age` or a session cookie plus server-side expiry. A `__Host-` name prefix makes browsers enforce `Secure`, `Path=/` and no `Domain`.",
    fence(`http.SetCookie(w, &http.Cookie{
	Name:     "__Host-sid",
	Value:    sessionID, // crypto/rand.Text(); the value means nothing by itself
	Path:     "/",
	MaxAge:   int((8 * time.Hour).Seconds()),
	HttpOnly: true,
	Secure:   true,
	SameSite: http.SameSiteLaxMode,
})`),
    "### JWTs (RFC 7519)",
    "A JWT in its common signed (JWS) form is three base64url parts: `header.payload.signature`. The header names the algorithm (`alg`), the payload holds **claims**: registered ones such as `iss` (issuer), `sub` (subject), `aud` (audience), `exp` (expiry, seconds since the epoch), `nbf` (not before), `iat` (issued at) and `jti` (token ID), plus your own. The signature is an HMAC (HS256, shared secret) or a public-key signature (RS256, ES256, EdDSA: the issuer signs with a private key and anyone verifies with the public key, often fetched from a JWKS endpoint).",
    "- The payload is **encoded, not encrypted**: anyone holding the token can read it. Never put secrets or personal data you would not show the user in it.\n- Verification is local and fast: no store lookup. That is the whole point, and also the problem: **a valid JWT stays valid until `exp`**. Revoking one early means keeping a denylist of `jti`s (or a per-user \"tokens issued before T are invalid\" timestamp), which every verifier must consult: you are back to a lookup, just a smaller one.",
    "### Verifying a JWT correctly (RFC 8725, JWT Best Current Practices)",
    "1. **Pin the algorithm** on the server. Never let the token's `alg` choose how it is verified: reject `none`, and never accept an HMAC algorithm with a key meant for RSA (the classic *algorithm confusion* attack, where the public key is used as an HMAC secret).\n2. Verify the signature with a **constant-time** comparison (`hmac.Equal`).\n3. Only then trust the payload: check `exp` and `nbf` (allow a small clock-skew leeway), `iss` equals the issuer you expect, and `aud` contains **your** service. A token minted for another service must not work on yours.\n4. Check the token type if you accept several kinds (RFC 8725 recommends explicit typing such as `typ: at+jwt` for access tokens, defined in RFC 9068), so an ID token cannot be replayed as an access token.",
    "### Access and refresh tokens",
    "Short-lived **access tokens** (minutes) limit how long a stolen or revoked one remains useful. A long-lived **refresh token**, sent only to the auth server, obtains new access tokens. Store refresh tokens server-side and **rotate** them: each use returns a new refresh token and invalidates the old one, and if an old one is ever presented again, someone has a copy, so revoke the whole family (RFC 9700 §4.14 describes rotation with this reuse detection).",
  ),
  deepDive: md(
    "### Where does a browser keep a token?",
    "`localStorage` is readable by any script on the page, so one XSS bug exfiltrates every token. An `HttpOnly` cookie cannot be read by script (XSS can still *use* it while the page is open, but cannot steal it for later). That is why the common recommendation for browser apps is a **backend-for-frontend**: the server holds tokens and the browser holds only an `HttpOnly` session cookie. JWTs in cookies are possible too; then the cookie rules above apply and you still have the revocation problem.",
    "### Storing passwords (the step before a session exists)",
    "Store only a slow, salted password hash: Argon2id, scrypt, bcrypt or PBKDF2, in that order of preference per the OWASP Password Storage Cheat Sheet. In Go, Argon2 and bcrypt live in `golang.org/x/crypto` (not the standard library, so not runnable in this sandbox):",
    fence(`import "golang.org/x/crypto/bcrypt"

hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
// later, at login:
err = bcrypt.CompareHashAndPassword(hash, []byte(attempt)) // nil means match`),
    "NIST SP 800-63B adds guidance on the policy side: allow long passphrases, check new passwords against lists of breached ones, and do not force periodic changes without evidence of compromise.",
    "### Signing and encrypting",
    "JWS (signed) gives integrity, not confidentiality. JWE (encrypted) hides the payload but is rarely needed for access tokens: if the client should not read claims, an opaque token plus server-side lookup (or token introspection, RFC 7662) is usually simpler.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Session store vs local JWT verification',
        design: {
          nodes: [
            { id: 'browser', kind: 'client', label: 'Browser', x: 80, y: 200 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 200 },
            { id: 'web', kind: 'go-service', label: 'web app', x: 460, y: 200, replicas: 3, config: { cookie: '__Host-sid; HttpOnly; Secure; SameSite=Lax' } },
            { id: 'sess', kind: 'redis', label: 'Session store', x: 680, y: 100, replicas: 2, config: { ttl: '8h idle 30m', revoke: 'DEL sid' } },
            { id: 'mobile', kind: 'client', label: 'Mobile app', x: 80, y: 440 },
            { id: 'auth', kind: 'go-service', label: 'auth service', x: 460, y: 440, config: { 'access token': 'JWT ES256, 10 min', 'refresh token': 'opaque, rotated' } },
            { id: 'orders', kind: 'microservice', label: 'orders API', x: 700, y: 330, replicas: 2, config: { verifies: 'sig, exp, iss, aud=orders-api' } },
            { id: 'rt', kind: 'postgres', label: 'Refresh tokens', x: 700, y: 520 },
          ],
          edges: [
            { id: 'e1', from: 'browser', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'web', protocol: 'http' },
            { id: 'e3', from: 'web', to: 'sess', protocol: 'redis', label: 'GET sid' },
            { id: 'e4', from: 'mobile', to: 'auth', protocol: 'https', label: 'login / refresh' },
            { id: 'e5', from: 'mobile', to: 'orders', protocol: 'https', label: 'Bearer JWT' },
            { id: 'e6', from: 'auth', to: 'rt', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Browser request with a session cookie',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Every request costs one store lookup; deleting the key revokes the session immediately.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2',
              name: 'Mobile request with a JWT access token',
              steps: [
                { edge: 'e4', note: 'Login (or refresh) returns a 10-minute access token and a rotated refresh token.' },
                { edge: 'e4', reverse: true },
                { edge: 'e5', note: 'orders verifies the signature with the auth service public key (cached) and checks exp, iss and aud: no call to the auth service.' },
                { edge: 'e5', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two common shapes. The browser app keeps state server-side and puts only an opaque ID in an `HttpOnly` cookie. The API used by the mobile app accepts short-lived JWTs that the orders service verifies on its own; revocation there works through short expiry plus refresh-token rotation in the auth service.",
    ),
  },
  tradeoffs: md(
    "| | Server-side session | Self-contained JWT |\n|---|---|---|\n| Revocation | Immediate: delete the row | Waits for `exp`, unless you add a denylist lookup |\n| Per-request cost | One store lookup (sub-millisecond for an in-memory store on the same network) | Signature verification, no network |\n| Size on the wire | Tens of bytes | Hundreds of bytes to kilobytes, on every request |\n| Infrastructure | A highly available store | Key management and rotation (JWKS), clock sync |\n| Data freshness | Always current (role change applies now) | Claims frozen until the token is reissued |\n| Fits | Browser app ↔ its own backend; anything needing instant logout | Many services or third parties verifying independently; short-lived access tokens |",
    "### Common middle grounds",
    "- **Short JWT plus refresh**: 5 to 15 minute access tokens bound the damage of a token you cannot recall; refresh-token rotation gives you a revocation point at the auth server.\n- **Opaque tokens with introspection** (RFC 7662): the token is a random string and resource servers ask the auth server about it (with caching). Revocable like a session, at the cost of a call.\n- **Edge converts**: a gateway validates the user's session and mints a short-lived internal JWT for downstream services, so internal calls carry identity without each service touching the session store.",
    "Avoid using JWTs as a session replacement *just because* it seems stateless: once you add logout, role changes and a denylist, you have a session store plus a harder-to-rotate signing key.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `session: alice true
session after logout: false
payload: {"iss":"https://auth.example.com","sub":"alice","aud":"orders-api","exp":1772367300,"jti":"t-001"}
verify: alice <nil>
edited payload: bad signature
alg none: unexpected alg "none"
14 min later: <nil>
15 min later: token expired`,
  },
  walkthrough: [
    { lines: [14, 17], text: "A fixed HMAC key for the demo only (real keys come from a secret store and have at least 256 bits of randomness). JWTs use **base64url without padding**, which is `base64.RawURLEncoding`." },
    { lines: [19, 34], text: "A session store is just a map from an opaque ID to server-side state. `Get` treats unknown and expired IDs the same way: not authenticated." },
    { lines: [36, 56], text: "`Sign` builds `base64url(header).base64url(payload)` (the *signing input*) and appends `base64url(HMAC-SHA256(key, signingInput))`. The header is fixed by the server: HS256." },
    { lines: [58, 63], text: "Sentinel errors so callers (and logs) can tell a malformed token from a forged or expired one, while the HTTP response stays a plain `401`." },
    { lines: [65, 92], text: "`Verify` in the safe order: exactly three parts; decode the header and **reject any alg other than the one we pinned**; recompute the HMAC and compare with `hmac.Equal` (constant time); only then decode and trust the claims; finally check `exp`. A production verifier also checks `iss`, `aud` and `nbf` with a small leeway, as the OIDC lesson's exercise does." },
    { lines: [95, 105], text: "Sessions: the lookup succeeds, then `delete` (logout) revokes it at once. The ID here is a fixed string so the output is stable; real IDs come from `crypto/rand`." },
    { lines: [107, 114], text: "A JWT for `alice`, valid 15 minutes, with audience `orders-api`. Decoding the middle part shows the payload in clear text: signed, **not encrypted**." },
    { lines: [116, 121], text: "Two classic attacks fail: editing the payload (`sub: admin`) breaks the signature, and a token claiming `alg: none` with an empty signature is rejected before any signature logic runs." },
    { lines: [123, 127], text: "There is no \"delete\" for the JWT: 14 minutes later it still verifies, even if the user logged out. It stops working only at `exp`. This is the revocation trade-off in one line of output." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. Delete the `if hdr.Alg != \"HS256\"` check (lines 77 to 79) and run again. The `alg none` token now fails with `bad signature` only because this verifier always computes HMAC. Libraries that dispatch on the header's `alg` (\"none\" means no check, \"HS256\" means use the key as an HMAC secret) are where the real attacks happened; pinning the algorithm removes the whole class.\n2. Change the session expiry on line 100 to `now.Add(-time.Minute)`. The first lookup now fails: server-side state controls validity, and you can change it at any time.\n3. Change `Exp` on line 109 to `now.Add(24 * time.Hour)` and look at the `14 min later` line again. A long-lived JWT means a long window in which logout means nothing. That is why access tokens are kept to minutes.\n4. Add a denylist: a `map[string]bool` of revoked `jti` values checked in `Verify`, and revoke `t-001` before step 4. It works, and you now have state that every verifier must share.",
    ),
  },
  production: md(
    "- **Keys**: generate HMAC keys with `crypto/rand` (32 bytes or more), load them from a secret store, and support **key rotation** with a key ID (`kid`) in the header so you can verify with old and new keys during a rollover. With asymmetric algorithms only the issuer holds the private key; services fetch public keys from a JWKS endpoint and cache them.\n- **Libraries**: in Go, mature JWT libraries (for example `github.com/golang-jwt/jwt/v5`, used in the Go track) let you pin accepted algorithms (`jwt.WithValidMethods`) and require `exp`, `iss` and `aud`. Use those options; do not hand-roll JWT parsing in production. The code in this lesson exists to show what the library must do.\n- **Session store availability**: a session store outage is an authentication outage. Replicate it, set sensible TTLs (idle and absolute timeouts), and decide what happens if it is down (usually: fail closed, show a login page).\n- **Logout everywhere** needs a per-user index of sessions (or a per-user \"valid after\" timestamp for tokens).\n- **Logging**: never log tokens, session IDs or cookies. Log the user ID and the token's `jti` if you need correlation.\n- **Rate-limit login** and token endpoints, and alert on spikes of `401`s or refresh-token reuse events, which indicate credential stuffing or token theft.",
  ),
  mistakes: [
    {
      title: 'Letting the token choose the verification algorithm',
      wrong: `tok, err := jwt.Parse(s, func(t *jwt.Token) (any, error) {
	return key, nil // whatever alg the header says
})`,
      right: `tok, err := jwt.Parse(s, func(t *jwt.Token) (any, error) {
	return key, nil
}, jwt.WithValidMethods([]string{"ES256"}), jwt.WithIssuer(iss), jwt.WithAudience("orders-api"), jwt.WithExpirationRequired())`,
      explanation: "If the verifier honours the header's `alg`, an attacker can send `alg: none`, or `HS256` signed with your RSA/EC **public** key used as an HMAC secret (algorithm confusion). RFC 8725 §3.1 requires that the library let the application pin the algorithms it accepts. Shown with `golang-jwt/jwt/v5` (a third-party module, not runnable here).",
    },
    {
      title: 'Comparing signatures with == or bytes.Equal',
      wrong: `if string(sig) == string(expected) { // returns at the first differing byte`,
      right: `if hmac.Equal(sig, expected) { // time does not depend on where they differ`,
      explanation: "An early-exit comparison leaks, through response time, how many leading bytes matched, which can let an attacker forge a MAC byte by byte. `hmac.Equal` (or `crypto/subtle.ConstantTimeCompare`) takes the same time for any mismatch position.",
    },
    {
      title: 'Treating the JWT payload as secret',
      wrong: `claims["ssn"] = user.SSN
claims["internal_role_notes"] = notes`,
      explanation: "A signed JWT is only base64url-encoded: paste it into any decoder and the claims are visible. It also ends up in browser storage, logs and proxies. Put an identifier in `sub` and look the rest up server-side.",
    },
    {
      title: 'Keeping the same session ID across login',
      wrong: `// login handler
sess := store.Get(r) // reuse the anonymous session
sess.UserID = user.ID`,
      right: `store.Delete(oldID)
newID := rand.Text()
store.Put(newID, Session{UserID: user.ID, Expires: now.Add(8 * time.Hour)})
setSessionCookie(w, newID)`,
      explanation: "If the ID does not change when privilege changes, an attacker who managed to set or learn the pre-login ID (session fixation) is logged in as the victim. Issue a fresh ID at login and when privileges change.",
    },
    {
      title: 'Long-lived access tokens with no revocation path',
      wrong: `exp: now.Add(30 * 24 * time.Hour) // "so users don't have to log in"`,
      right: `access:  10 * time.Minute  (JWT)
refresh: 30 * 24 * time.Hour (opaque, server-side, rotated, revocable)`,
      explanation: "A month-long bearer token that cannot be recalled is a month-long incident if it leaks. Keep access tokens short and put long-lived state where you can revoke it.",
    },
  ],
  bestPractices: [
    "Default to server-side sessions with an `HttpOnly`, `Secure`, `SameSite=Lax` cookie for browser apps talking to their own backend.",
    "Generate session IDs and keys with `crypto/rand` (at least 128 bits for IDs); rotate the session ID on login and privilege change.",
    "When verifying JWTs, pin the accepted algorithms, compare MACs in constant time, and require `exp`, `iss` and `aud`.",
    "Keep access tokens short-lived; use rotating, server-side refresh tokens with reuse detection to keep a revocation point.",
    "Never put secrets in JWT claims, never store tokens in `localStorage`, and never log credentials.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "A token's middle part is decoded with no key at all. What does this print?",
      code: `package main

import (
	"encoding/base64"
	"fmt"
	"strings"
)

func main() {
	tok := "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhbGljZSIsInJvbGUiOiJ1c2VyIn0.c2lnbmF0dXJl"
	payload := strings.Split(tok, ".")[1]
	b, err := base64.RawURLEncoding.DecodeString(payload)
	fmt.Println(string(b), err)
}`,
      answer: `{"sub":"alice","role":"user"} <nil>`,
      explanation: "The JWT payload is base64url-encoded JSON, readable by anyone holding the token. The signature only prevents **changing** it, not reading it.",
    },
    {
      kind: 'mcq',
      prompt: "An employee is fired and must lose access **immediately**. Their app uses 24-hour JWT access tokens verified locally by 12 services, with no denylist. What is true?",
      options: [
        'Deleting the user from the database revokes the token',
        'Their current token keeps working on all 12 services until it expires, up to 24 hours',
        'Rotating the refresh token revokes the access token',
        'The token expires as soon as the user logs out',
      ],
      answer: 1,
      explanation: "Local verification never consults the user database. Without a shared denylist (or a per-user \"not before\" check), the only things that stop the token are `exp` or rotating the signing key, which logs everyone out. That is why access tokens should live minutes, not a day.",
    },
    {
      kind: 'findbug',
      prompt: "Which line makes this JWT verifier vulnerable to forged tokens?",
      code: `func verify(tok string, keys map[string][]byte) (Claims, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return Claims{}, errMalformed
	}
	hdr, err := decodeHeader(parts[0])
	if err != nil {
		return Claims{}, err
	}
	if hdr.Alg == "none" {
		return decodeClaims(parts[1])
	}
	if !checkSig(hdr.Alg, keys[hdr.Alg], parts) {
		return Claims{}, errSignature
	}
	return decodeClaims(parts[1])
}`,
      bugLines: [10, 11],
      explanation: "A token that says `alg: none` is accepted with no signature at all, so anyone can mint any claims. The verifier must pin the algorithm(s) it expects and reject everything else; also note the claims (`exp`, `iss`, `aud`) are never checked here.",
    },
    {
      kind: 'mcq',
      prompt: "Which cookie setting stops injected page JavaScript (an XSS bug) from **reading** the session cookie?",
      options: ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/'],
      answer: 1,
      explanation: "`HttpOnly` hides the cookie from `document.cookie`. `Secure` restricts it to HTTPS, `SameSite` controls cross-site sending (CSRF), and `Path` scopes which URLs receive it.",
    },
    {
      kind: 'mcq',
      prompt: "With refresh-token rotation, the auth server receives a refresh token that was **already used** once. What should it do?",
      options: [
        'Accept it; the client probably retried after a network error',
        'Reject only that token',
        'Revoke the whole token family, ending the session for both the attacker and the legitimate user',
        'Issue a new access token but no refresh token',
      ],
      answer: 2,
      explanation: "A used token showing up again means two parties hold copies, and the server cannot tell which is legitimate. Revoking the family (RFC 9700 §4.14) forces a fresh login. Some servers allow a very short grace period for genuine network retries; that is a deliberate, bounded exception.",
    },
  ],
  exercises: [
    {
      id: 'b7-sessions-ex1',
      title: 'Verify an HMAC-signed session cookie',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Some apps keep small session data **in** the cookie, signed so the client cannot change it. `Sign` produces `<userID>|<expiresUnix>.<base64url HMAC-SHA256>`.",
        "Implement `Verify(cookie, key, now)`: split at the **last** `.`, decode the signature (`base64.RawURLEncoding`), recompute the HMAC over the payload and compare with `hmac.Equal`. Only after the signature matches, parse the user ID and expiry, and reject the cookie when `now.Unix() >= expires`. Any malformed input returns `\"\", false`.",
      ),
      starter: cookieStarter,
      solution: cookieSolution,
      hints: [
        "`strings.LastIndexByte(cookie, '.')` finds the separator; a result of -1 means malformed.",
        "Compute the expected MAC exactly as `Sign` does, then `hmac.Equal(sig, expected)`.",
        "`strings.Cut(payload, \"|\")` splits the user ID from the expiry; `strconv.ParseInt` parses it.",
      ],
      check: { type: 'test', testCode: cookieTest },
      expectedOutputDescription: "`go test` passes: valid cookies verify; edited user or expiry, wrong key, malformed signatures and expired cookies are all rejected.",
    },
    {
      id: 'b7-sessions-ex2',
      title: 'Refresh-token rotation with reuse detection',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Store.Rotate(tok)` for rotating refresh tokens:",
        "- Unknown token, or a token whose family has been revoked: return `ErrInvalid`.\n- A token that was **already used**: revoke its whole family and return `ErrReuse` (someone else holds a copy).\n- Otherwise: mark it used, create a new token (with `s.next()`) in the **same family** for the same user, and return it.",
        "Token generation is injected so the tests are deterministic; in production `next` would return `rand.Text()`.",
      ),
      starter: rotateStarter,
      solution: rotateSolution,
      hints: [
        "Look the token up first; check `s.revoked[e.family]` before anything else.",
        "If `e.used` is already true, set `s.revoked[e.family] = true` and return `ErrReuse`.",
        "The new entry copies `family` and `userID` from the old one.",
      ],
      check: { type: 'test', testCode: rotateTest },
      expectedOutputDescription: "`go test` passes: a rotation chain works, replaying a used token revokes the family, and other users' families are untouched.",
    },
  ],
  realWorld: md(
    "- **OWASP** maintains the Session Management Cheat Sheet (ID length and entropy, cookie attributes, rotation on login, idle and absolute timeouts) and a JWT cheat sheet that documents the `none` and algorithm-confusion pitfalls; both are linked below.\n- **IETF**: RFC 8725 (JSON Web Token Best Current Practices) was written because of real vulnerabilities in JWT libraries, including accepting `alg: none` and confusing RSA public keys with HMAC secrets. RFC 9700 (OAuth 2.0 Security Best Current Practice, January 2025) requires sender-constrained or rotating refresh tokens for public clients.\n- A common industry pattern (generic, not tied to one company): browser apps use a backend-for-frontend with cookie sessions, while mobile apps and service-to-service calls use short-lived JWT access tokens plus rotating refresh tokens.",
  ),
  goConnection: {
    lessons: ['l5-authn-basics', 'l5-authn-middleware', 'l5-sessions', 'l5-jwt', 'l7-security-crypto', 'l3-middleware-pattern'],
    note: md(
      "The Go track builds the pieces: `net/http` cookies with `HttpOnly`, `Secure` and `SameSite`; an auth middleware that resolves the caller once and stores it under a typed context key; HMAC-signed cookies with `crypto/hmac`; and JWT verification with `golang-jwt` using `WithValidMethods`. The stdlib supplies everything for the primitives used here: `crypto/rand.Text` for IDs, `crypto/hmac` and `hmac.Equal`, `encoding/base64.RawURLEncoding` and `encoding/json`.",
    ),
  },
  summary: [
    'Sessions put an opaque random ID in a cookie and keep state on the server: instant revocation, one lookup per request.',
    'JWTs carry signed, readable claims verified locally: no lookup, but they stay valid until exp unless you add a denylist.',
    'Verify JWTs by pinning the algorithm, comparing the MAC in constant time, then checking exp, nbf, iss and aud.',
    'Session cookies should be HttpOnly, Secure and SameSite, with the ID rotated at login.',
    'Short-lived access tokens plus rotating refresh tokens with reuse detection give you both cheap verification and a revocation point.',
  ],
  furtherReading: [
    { title: 'RFC 7519: JSON Web Token (JWT)', url: 'https://www.rfc-editor.org/rfc/rfc7519', kind: 'spec' },
    { title: 'RFC 8725: JSON Web Token Best Current Practices', url: 'https://www.rfc-editor.org/rfc/rfc8725', kind: 'spec' },
    { title: 'RFC 6265: HTTP State Management Mechanism (cookies)', url: 'https://www.rfc-editor.org/rfc/rfc6265', kind: 'spec' },
    { title: 'OWASP Session Management Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP JSON Web Token Cheat Sheet for Java', url: 'https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP Password Storage Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html', kind: 'official' },
    { title: 'NIST SP 800-63B: Authentication and Lifecycle Management', url: 'https://pages.nist.gov/800-63-4/sp800-63b.html', kind: 'spec' },
    { title: 'Go: package crypto/hmac', url: 'https://pkg.go.dev/crypto/hmac', kind: 'package' },
  ],
  glossary: ['sd-session', 'sd-jwt', 'sd-session-fixation', 'sd-refresh-token-rotation', 'sd-jwt-alg-confusion'],
  thinking: {
    model:
      'Every login produces a bearer credential, and the whole design is a choice about **where the truth about it lives**: on your server (a session row you can delete) or inside the credential itself (a signed claim you cannot recall until it expires). Ask "how do I kill this one credential in the next minute?" and the right answer for your system falls out.',
    questions: [
      'Who has to verify this credential: one backend, or many services and third parties that cannot share a store?',
      'How fast must a logout, password change or fired employee take effect?',
      'Where does the client keep it, and what can JavaScript on the page read?',
      'What exactly does the verifier check, and in what order, before trusting a single claim?',
      'If one token leaks, what is its lifetime and how would we even notice?',
    ],
    approach: [
      'Write down the verifiers (browser to own backend, mobile app, internal services, partners) and the revocation deadline you need.',
      'Default to an opaque session ID in an HttpOnly, Secure, SameSite cookie when one backend verifies and instant revocation matters.',
      'Reach for signed tokens only when many independent verifiers need identity without a central lookup; then keep them short-lived.',
      'Put the revocation point somewhere: the session store, or a refresh token that is checked, rotated and reuse-detected on every refresh.',
      'Pin the verification algorithm and key on the server, compare MACs in constant time, then check exp, nbf, iss and aud before reading claims.',
    ],
    rulesOfThumb: [
      'A browser talking to its own backend wants sessions; JWTs earn their keep only across service or organisation boundaries.',
      'Access tokens live minutes, refresh tokens live days; if you cannot revoke an access token, its lifetime is your exposure window.',
      'Never put anything in a JWT payload you would not print in a log: it is signed, not encrypted.',
      'A JWT denylist checked on every request is a session store with extra steps; if you need one everywhere, consider plain sessions.',
    ],
    misconceptions: [
      {
        myth: 'JWTs are more secure than sessions because they are signed.',
        reality: 'Both are bearer credentials. A random session ID cannot be forged either, and sessions are easier to revoke; signing only removes the lookup.',
      },
      {
        myth: 'Storing the token in localStorage is fine because the site uses HTTPS.',
        reality: 'HTTPS protects the wire, not the page. Any XSS can read localStorage; an HttpOnly cookie is out of reach of page scripts.',
      },
    ],
    models: ['where-is-the-state', 'name-the-tradeoff', 'think-like-an-attacker'],
  },
}
