import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

const signedCookieProgram = go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

// sign returns "payload.mac" where payload carries the value and an expiry.
// The cookie name is part of the MAC, so a value can't be moved to another cookie.
func sign(key []byte, name, value string, exp time.Time) string {
	payload := b64.EncodeToString([]byte(value + "|" + strconv.FormatInt(exp.Unix(), 10)))
	return payload + "." + b64.EncodeToString(mac(key, name, payload))
}

func mac(key []byte, name, payload string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(name + "=" + payload))
	return h.Sum(nil)
}

var errInvalid = errors.New("invalid cookie")

func verify(key []byte, name, signed string, now time.Time) (string, error) {
	payload, sig, ok := strings.Cut(signed, ".")
	if !ok {
		return "", errInvalid
	}
	got, err := b64.DecodeString(sig)
	if err != nil || !hmac.Equal(got, mac(key, name, payload)) {
		return "", errInvalid
	}
	raw, err := b64.DecodeString(payload)
	if err != nil {
		return "", errInvalid
	}
	value, expStr, ok := strings.Cut(string(raw), "|")
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if !ok || err != nil {
		return "", errInvalid
	}
	if now.Unix() >= exp {
		return "", errors.New("cookie expired")
	}
	return value, nil
}
`

export const lesson: Lesson = {
  id: 'l5-sessions',
  moduleId: 'l5-m10-jwt-sessions',
  title: 'Sessions and signed cookies',
  minutes: 14,
  glossary: ['sd-session', 'hmac', 'constant-time-compare', 'sd-session-fixation'],
  objectives: [
    'Compare server-side sessions with client-side signed cookies',
    'Sign and verify cookie values with crypto/hmac, binding the cookie name and an expiry',
    'Rotate the session ID on login and destroy it on logout to prevent fixation',
    'Choose idle and absolute timeouts and know how revocation works in each design',
  ],
  skills: ['backend', 'security'],
  intro: md(
    "After login the server must recognize the browser on every following request. There are two broad designs. **Server-side sessions**: the cookie holds only a random session ID; the data (user ID, expiry, CSRF token) lives in a store (database, Redis) keyed by that ID. **Client-side state**: the cookie holds the data itself, protected by a **signature** so the client can read it but not change it.",
    "Server-side sessions are the default for browser apps: tiny cookies, instant revocation (delete the row), and no secrets in the browser. Signed values are the building block for stateless designs, and you'll also use them for small things like CSRF tokens or \"remember this choice\" cookies. Both need an HMAC, which Go's `crypto/hmac` provides.",
  ),
  analogy: md(
    "A server-side session is a coat-check ticket: the number means nothing alone, the coat stays behind the counter, and staff can void a ticket instantly. A signed cookie is a concert wristband with a tamper-evident seal: the information is on your wrist for anyone to read, the seal proves the venue issued it, but if they want to ban you before it expires, they have to keep a list at the door.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /login', 'POST /logout', 'GET /me'],
        middleware: ['logging', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "In this model the `auth` step is where the session cookie is verified (signature check, or a lookup of the session ID in the store, which is the database step). Untick the credential to see the request rejected before any handler runs; with it, the handler reads the user that the middleware resolved.",
    ),
  },
  internals: md(
    "### HMAC in Go",
    "`hmac.New(sha256.New, key)` returns a `hash.Hash`; write the message and call `Sum(nil)` for the 32-byte tag. Verify by recomputing the tag and comparing with `hmac.Equal`, which runs in constant time. Only someone with the key can produce a valid tag, so a client can't alter the value without detection. Note: **signed is not encrypted**. The payload is base64, readable by anyone; never put secrets in it. (For confidentiality use authenticated encryption such as AES-GCM.)",
    "### What to bind into the MAC",
    "- The **cookie name**, so a valid value from one cookie can't be replayed in another.\n- An **expiry** inside the signed payload. The cookie's own `Max-Age` is advisory: the client can keep and resend an old cookie, so the server must check a signed expiry.\n- A key version if you rotate keys, so old cookies verify with the old key during a transition.",
    "### Server-side session lifecycle",
    "- **Create on login with a fresh ID** from `crypto/rand`. Reusing an ID that existed before login enables *session fixation*: an attacker plants a known ID in the victim's browser, the victim logs in, and the attacker's ID is now authenticated.\n- **Rotate** the ID on privilege changes (login, sudo mode, password change).\n- **Expire**: an idle timeout (e.g. 30 minutes since last use) plus an absolute timeout (e.g. 12 hours since login).\n- **Logout** deletes the server-side session and sets the cookie with `MaxAge: -1`.",
    "### Revocation",
    "Server-side: delete the session and it's gone on the next request. Signed client state: valid until it expires unless you keep a server-side deny-list or a per-user \"sessions valid after\" timestamp, which reintroduces a lookup. This tradeoff is the heart of the sessions vs JWT debate in the next lesson.",
    "### Cookies mean CSRF",
    "Whichever design you pick, the browser attaches the cookie automatically, including to requests another site triggers. Set the flags from [Authentication fundamentals](/lesson/l5-authn-basics) (`HttpOnly`, `Secure`, `SameSite=Lax`) and protect state-changing endpoints against cross-site request forgery, for example with `http.CrossOriginProtection` (Go 1.25+, see [Essential middleware](/lesson/l5-middleware-essentials)) or a per-session CSRF token stored in the session.",
  ),
  deepDive: md(
    "### Libraries",
    "`github.com/gorilla/securecookie` implements signed (and optionally encrypted) cookie values; `github.com/alexedwards/scs/v2` is a full session manager with stores for Postgres, Redis and others, handling rotation and timeouts for you. Writing your own is a good exercise; in production, a reviewed library avoids subtle mistakes.",
    "### Key management",
    "Load the HMAC key from configuration (environment or secret manager), at least 32 random bytes. To rotate, sign with the new key and verify against new then old for one cookie lifetime, then drop the old key.",
    "### A session store interface",
    fence(`type Session struct {
	UserID    int
	CreatedAt time.Time
	LastSeen  time.Time
}

type SessionStore interface {
	Create(ctx context.Context, s Session) (id string, err error)
	Get(ctx context.Context, id string) (Session, error)
	Touch(ctx context.Context, id string, now time.Time) error
	Delete(ctx context.Context, id string) error
}`),
  ),
  example: {
    runnable: true,
    code: signedCookieProgram + '\n' + go`

func main() {
	key := []byte("server-secret-32-bytes-from-env!")
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

	c := sign(key, "session", "uid=42", now.Add(time.Hour))
	fmt.Println("cookie:", c)

	fmt.Println(verify(key, "session", c, now))
	fmt.Println(verify(key, "session", c, now.Add(2*time.Hour)))

	tampered := b64.EncodeToString([]byte("uid=1|1767272400")) + c[strings.Index(c, "."):]
	fmt.Println(verify(key, "session", tampered, now))
	fmt.Println(verify(key, "prefs", c, now))
	fmt.Println(verify([]byte("another-key"), "session", c, now))
}
`,
    expectedOutput: `cookie: dWlkPTQyfDE3NjcyNzI0MDA.8EUhY9o6SuepV3sbvsMRR9QU5ryHUVZmsgyU-6Mzjzw
uid=42 <nil>
 cookie expired
 invalid cookie
 invalid cookie
 invalid cookie`,
  },
  walkthrough: [
    { lines: [16, 21], text: "`sign` packs the value and a Unix expiry into a base64url payload, then appends the HMAC tag. The result is safe to put in a cookie: no spaces, commas or semicolons." },
    { lines: [23, 27], text: "The MAC covers `name=payload`. Binding the cookie name means a value signed for `session` won't verify as `prefs`." },
    { lines: [31, 39], text: "`verify` splits at the dot, decodes the tag and compares it with a recomputed one using `hmac.Equal` (constant time). Signature first: nothing in the payload is trusted before this check." },
    { lines: [40, 52], text: "Only then decode the payload and parse the expiry. A malformed payload is still invalid even with a valid tag; an expired one gets its own error." },
    { lines: [55, 60], text: "A fixed clock makes the demo deterministic. In a handler you'd pass `time.Now()`. The payload `dWlkPTQy...` is just base64 of `uid=42|1767272400`: readable, not secret." },
    { lines: [62, 68], text: "Valid now; expired two hours later; a tampered payload (uid changed to 1) fails because the old tag doesn't match; the same cookie under another name fails; another key fails." },
  ],
  mistakes: [
    {
      title: 'Comparing MACs with == or bytes.Equal',
      wrong: go`
if string(got) == string(expected) { /* ... */ }`,
      right: go`
if hmac.Equal(got, expected) { /* ... */ }`,
      explanation: "Early-exit comparisons leak, through timing, how many leading bytes of a forged tag are correct, enabling byte-by-byte forgery. `hmac.Equal` compares in constant time.",
    },
    {
      title: 'Trusting the cookie\'s Max-Age for expiry',
      wrong: go`
http.SetCookie(w, &http.Cookie{Name: "session", Value: sign(key, "uid=42"), MaxAge: 3600})
// verify only checks the signature`,
      right: go`
http.SetCookie(w, &http.Cookie{Name: "session", Value: sign(key, "session", "uid=42", time.Now().Add(time.Hour)), MaxAge: 3600})
// verify checks the signature AND the signed expiry`,
      explanation: "`Max-Age` tells a well-behaved browser when to delete the cookie. An attacker who copied it can resend it forever. The expiry must be inside the signed data and checked on the server.",
    },
    {
      title: 'Keeping the same session ID across login',
      wrong: go`
// user was browsing anonymously with session ID s
store.SetUser(s, user.ID) // same ID, now authenticated`,
      right: go`
store.Delete(ctx, oldID)
id, _ := store.Create(ctx, Session{UserID: user.ID, CreatedAt: now, LastSeen: now})
http.SetCookie(w, sessionCookie(id))`,
      explanation: "If an attacker can set or learn the pre-login ID (session fixation), upgrading that ID in place hands them an authenticated session. Always issue a new ID at login.",
    },
    {
      title: 'Putting secrets in a signed cookie',
      explanation: "Signing protects integrity, not confidentiality. Anyone can base64-decode the payload, so emails, roles you don't want disclosed, or internal IDs are exposed. Store only what the client may see, or keep the data server-side.",
    },
  ],
  bestPractices: [
    "Default to server-side sessions with a random ID cookie for browser apps.",
    "Sign client-held values with HMAC-SHA256, binding the cookie name and an expiry; verify with `hmac.Equal`.",
    "Issue a new session ID on login and privilege changes; delete it server-side on logout.",
    "Enforce both idle and absolute timeouts on the server.",
    "Keep signing keys in configuration, 32+ random bytes, with a rotation plan.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does an HMAC-signed cookie guarantee?',
      options: [
        'The client cannot read the value',
        'The value was produced by someone holding the key and hasn\'t been modified',
        'The cookie can only be sent over HTTPS',
        'The cookie can be revoked instantly',
      ],
      answer: 1,
      explanation: "An HMAC provides integrity and authenticity. Confidentiality needs encryption; HTTPS-only needs the Secure flag; instant revocation needs server-side state.",
    },
    {
      kind: 'mcq',
      prompt: 'Which attack does issuing a fresh session ID at login prevent?',
      options: ['Cross-site scripting', 'Session fixation', 'SQL injection', 'Clickjacking'],
      answer: 1,
      explanation: "In session fixation the attacker makes the victim use a session ID the attacker knows; if login upgrades that same ID, the attacker is logged in as the victim.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
)

func tag(key, msg string) []byte {
	h := hmac.New(sha256.New, []byte(key))
	h.Write([]byte(msg))
	return h.Sum(nil)
}

func main() {
	a := tag("k", "uid=42")
	fmt.Println(len(a), hex.EncodeToString(a)[:8])
	fmt.Println(hmac.Equal(a, tag("k", "uid=42")))
	fmt.Println(hmac.Equal(a, tag("k", "uid=43")), hmac.Equal(a, tag("K", "uid=42")))
}
`,
      answer: `32 fa9cab84
true
false false`,
      explanation: "HMAC-SHA256 tags are 32 bytes and deterministic for the same key and message. Changing either the message or the key produces a completely different tag.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line lets a client extend their session forever?',
      code: go`
func readSession(r *http.Request) (int, bool) {
	c, err := r.Cookie("session")
	if err != nil {
		return 0, false
	}
	payload, sig, _ := strings.Cut(c.Value, ".")
	if !hmac.Equal(decode(sig), mac(key, "session", payload)) {
		return 0, false
	}
	uid, exp := parse(payload)
	_ = exp
	return uid, true
}`,
      bugLines: [10, 11],
      explanation: "The signed expiry is parsed but discarded, so an old (or stolen) cookie stays valid forever. Compare `exp` with the current time and reject expired cookies.",
    },
  ],
  exercises: [
    {
      id: 'l5-sessions-ex1',
      title: 'Verify a signed cookie',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "`sign` and `mac` are given; they produce `base64url(value|unixExpiry) + \".\" + base64url(HMAC-SHA256(key, name + \"=\" + payload))`. Implement `verify(key []byte, name, signed string, now time.Time) (string, error)`:",
        "- Split at the **first** `.`; no dot → `ErrInvalid`.\n- Decode the tag and compare it with `mac(key, name, payload)` using `hmac.Equal`; mismatch or bad base64 → `ErrInvalid`.\n- Decode the payload and split it at the **last** `|` (the value may itself contain `|`); a malformed payload or non-integer expiry → `ErrInvalid`.\n- If `now` is at or after the expiry → `ErrExpired`.\n- Otherwise return the value.",
      ),
      starter: go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"time"
)

var b64 = base64.RawURLEncoding

var (
	ErrInvalid = errors.New("invalid cookie")
	ErrExpired = errors.New("cookie expired")
)

func sign(key []byte, name, value string, exp time.Time) string {
	payload := b64.EncodeToString([]byte(value + "|" + strconv.FormatInt(exp.Unix(), 10)))
	return payload + "." + b64.EncodeToString(mac(key, name, payload))
}

func mac(key []byte, name, payload string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(name + "=" + payload))
	return h.Sum(nil)
}

func verify(key []byte, name, signed string, now time.Time) (string, error) {
	// TODO
	return "", ErrInvalid
}

func main() {
	key := []byte("0123456789abcdef0123456789abcdef")
	now := time.Unix(1_000_000, 0)
	c := sign(key, "session", "uid=7", now.Add(time.Minute))
	fmt.Println(verify(key, "session", c, now))
}
`,
      solution: go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

var (
	ErrInvalid = errors.New("invalid cookie")
	ErrExpired = errors.New("cookie expired")
)

func sign(key []byte, name, value string, exp time.Time) string {
	payload := b64.EncodeToString([]byte(value + "|" + strconv.FormatInt(exp.Unix(), 10)))
	return payload + "." + b64.EncodeToString(mac(key, name, payload))
}

func mac(key []byte, name, payload string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(name + "=" + payload))
	return h.Sum(nil)
}

func verify(key []byte, name, signed string, now time.Time) (string, error) {
	payload, sig, ok := strings.Cut(signed, ".")
	if !ok {
		return "", ErrInvalid
	}
	got, err := b64.DecodeString(sig)
	if err != nil || !hmac.Equal(got, mac(key, name, payload)) {
		return "", ErrInvalid
	}
	raw, err := b64.DecodeString(payload)
	if err != nil {
		return "", ErrInvalid
	}
	s := string(raw)
	i := strings.LastIndex(s, "|")
	if i < 0 {
		return "", ErrInvalid
	}
	exp, err := strconv.ParseInt(s[i+1:], 10, 64)
	if err != nil {
		return "", ErrInvalid
	}
	if now.Unix() >= exp {
		return "", ErrExpired
	}
	return s[:i], nil
}

func main() {
	key := []byte("0123456789abcdef0123456789abcdef")
	now := time.Unix(1_000_000, 0)
	c := sign(key, "session", "uid=7", now.Add(time.Minute))
	fmt.Println(verify(key, "session", c, now))
}
`,
      hints: [
        "`strings.Cut(signed, \".\")` splits at the first dot. Check the tag with `hmac.Equal(got, mac(key, name, payload))` before trusting anything else.",
        "`strings.LastIndex(s, \"|\")` finds the separator before the expiry, so values containing `|` still work.",
        "Return `ErrExpired` when `now.Unix() >= exp`, and `ErrInvalid` for every structural problem.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"errors"
	"strings"
	"testing"
	"time"
)

var key = []byte("0123456789abcdef0123456789abcdef")
var now = time.Unix(1_000_000, 0)

func TestValid(t *testing.T) {
	for _, v := range []string{"uid=7", "a|b|c", ""} {
		c := sign(key, "session", v, now.Add(time.Minute))
		got, err := verify(key, "session", c, now)
		if err != nil || got != v {
			t.Errorf("value %q: got (%q, %v)", v, got, err)
		}
	}
}

func TestExpired(t *testing.T) {
	c := sign(key, "session", "uid=7", now)
	if _, err := verify(key, "session", c, now); !errors.Is(err, ErrExpired) {
		t.Fatalf("at expiry: err = %v, want ErrExpired", err)
	}
}

func TestInvalid(t *testing.T) {
	c := sign(key, "session", "uid=7", now.Add(time.Minute))
	payload, sig, _ := strings.Cut(c, ".")
	forged := b64.EncodeToString([]byte("uid=1|9999999999")) + "." + sig
	cases := map[string][2]string{
		"no dot":         {"session", payload},
		"bad base64 sig": {"session", payload + ".***"},
		"forged payload": {"session", forged},
		"other name":     {"prefs", c},
		"truncated sig":  {"session", c[:len(c)-2]},
	}
	for name, in := range cases {
		if _, err := verify(key, in[0], in[1], now); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
	if _, err := verify([]byte("wrong-key-wrong-key-wrong-key-xx"), "session", c, now); !errors.Is(err, ErrInvalid) {
		t.Errorf("wrong key: err = %v, want ErrInvalid", err)
	}
}

func TestMalformedPayloadWithValidMAC(t *testing.T) {
	p := b64.EncodeToString([]byte("no-separator"))
	c := p + "." + b64.EncodeToString(mac(key, "session", p))
	if _, err := verify(key, "session", c, now); !errors.Is(err, ErrInvalid) {
		t.Errorf("payload without |: err = %v, want ErrInvalid", err)
	}
	p = b64.EncodeToString([]byte("uid=1|soon"))
	c = p + "." + b64.EncodeToString(mac(key, "session", p))
	if _, err := verify(key, "session", c, now); !errors.Is(err, ErrInvalid) {
		t.Errorf("non-numeric expiry: err = %v, want ErrInvalid", err)
	}
}
`,
      },
      expectedOutputDescription: 'Valid cookies return their value; expired ones ErrExpired; every forged, renamed, truncated or malformed cookie ErrInvalid.',
    },
  ],
  summary: [
    'Server-side sessions keep data in a store behind a random ID; signed cookies keep data on the client, protected by an HMAC.',
    'crypto/hmac with SHA-256 signs; hmac.Equal verifies in constant time.',
    'Bind the cookie name and a signed expiry into the MAC; Max-Age alone is not enforcement.',
    'Signed is not encrypted: never put secrets in a signed cookie.',
    'Issue a new session ID at login, enforce idle and absolute timeouts, and delete the session at logout.',
  ],
  furtherReading: [
    { title: 'crypto/hmac package documentation', url: 'https://pkg.go.dev/crypto/hmac', kind: 'package' },
    { title: 'OWASP Session Management Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html', kind: 'official' },
    { title: 'alexedwards/scs session manager', url: 'https://github.com/alexedwards/scs', kind: 'repo' },
    { title: 'gorilla/securecookie', url: 'https://github.com/gorilla/securecookie', kind: 'repo' },
  ],
  thinking: {
    model:
      'A session is either a key to a locker on the server (server-side session) or a sealed note the client carries (signed cookie). The locker can be emptied at any time; the sealed note is valid until it expires, and anyone can read it even though nobody can change it.',
    questions: [
      'Must I be able to end a session immediately (logout everywhere, ban)?',
      'Where does the session data live, and how big is it?',
      'Is anything in the cookie secret, or only tamper-sensitive?',
      'What enforces expiry: the browser, or my server checking a signed time?',
      'Does the session ID change when the user logs in or gains privileges?',
    ],
    approach: [
      'Pick the design from the revocation need: instant revoke points to server-side sessions.',
      'For signed cookies, sign the name, value and expiry together, and verify with hmac.Equal.',
      'Enforce idle and absolute timeouts on the server, not with Max-Age alone.',
      'Rotate the ID on login and delete the session server-side on logout.',
      'Plan key rotation: accept the old signing key for a while, sign with the new one.',
    ],
    rulesOfThumb: [
      'Default to server-side sessions for browser apps; they are simpler to reason about.',
      'Signed is not encrypted: put only data you would show the user.',
      'Short idle timeout plus a longer absolute timeout covers most products.',
    ],
    misconceptions: [
      {
        myth: 'A cookie with Max-Age expires on the server too.',
        reality: 'Max-Age is a hint to the browser; a copied cookie keeps working unless the server checks a signed expiry or a server-side record.',
      },
    ],
    models: ['where-is-the-state', 'think-like-an-attacker', 'name-the-tradeoff'],
  },
}
