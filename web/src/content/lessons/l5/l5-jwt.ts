import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

const S = (s: string) => ({ name: 'token', type: 'string', value: JSON.stringify(s) })
const forged = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9.'
const partsVar = { name: 'parts', type: '[]string', value: '[eyJhbGciOiJub25lIn0 eyJzdWIiOiJhZG1pbiJ9 ]' }
const rawVar = { name: 'raw', type: '[]byte (shown as text)', value: '{"alg":"none"}' }

const signVerify = go`
package main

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

var b64 = base64.RawURLEncoding

type Claims struct {
	Sub string ´json:"sub"´
	Iss string ´json:"iss"´
	Exp int64  ´json:"exp"´
	Iat int64  ´json:"iat"´
}

func Sign(c Claims, key []byte) (string, error) {
	header := b64.EncodeToString([]byte(´{"alg":"HS256","typ":"JWT"}´))
	body, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	signingInput := header + "." + b64.EncodeToString(body)
	m := hmac.New(sha256.New, key)
	m.Write([]byte(signingInput))
	return signingInput + "." + b64.EncodeToString(m.Sum(nil)), nil
}
`

export const lesson: Lesson = {
  id: 'l5-jwt',
  moduleId: 'l5-m10-jwt-sessions',
  title: 'JSON Web Tokens',
  minutes: 16,
  glossary: ['sd-jwt', 'hmac', 'constant-time-compare', 'sd-jwt-alg-confusion', 'sd-refresh-token-rotation', 'sd-clock-skew'],
  objectives: [
    'Read a JWT: base64url header, claims and signature, and what each protects',
    'Implement HS256 signing and verification with crypto/hmac and encoding/base64',
    'Avoid the classic pitfalls: alg "none", algorithm confusion, unchecked exp/iss/aud',
    'Design short-lived access tokens with revocable refresh tokens, and know when sessions are better',
    'Recognize the equivalent golang-jwt/jwt/v5 API used in real projects',
  ],
  skills: ['backend', 'security'],
  intro: md(
    "A **JSON Web Token** (JWT, RFC 7519) is a compact, signed bundle of claims: `xxxxx.yyyyy.zzzzz`. The first part is a JSON header (`{\"alg\":\"HS256\",\"typ\":\"JWT\"}`), the second a JSON object of **claims** (`sub`, `exp`, ...), the third a signature over the first two. Each part is base64url-encoded without padding.",
    "The appeal is statelessness: any service holding the verification key can check a token and trust its claims without a database lookup. The cost is that a valid token can't easily be taken back before it expires. JWTs are a good fit for service-to-service calls and for short-lived API access tokens; for ordinary browser logins, the server-side sessions from the previous lesson are usually simpler and safer.",
    "Go's standard library has no JWT package. In this lesson you'll implement HS256 (HMAC-SHA256) yourself with `crypto/hmac` and `encoding/base64` to see exactly what a library does, then look at the real-world API of `github.com/golang-jwt/jwt/v5`.",
  ),
  analogy: md(
    "A JWT is a signed visitor badge written in plain ink: anyone can read the name and the expiry printed on it, and the embossed seal (signature) proves the front desk issued it unchanged. The guard checks the seal, the expiry and that it's a badge from *this* building (issuer and audience). What the guard must never do is accept a badge that says \"no seal needed\" on it.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Rejecting an alg "none" token by pinning the algorithm',
        code: go`
package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
)

func checkAlg(token string) error {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return fmt.Errorf("want 3 parts, got %d", len(parts))
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return err
	}
	var h struct {
		Alg string ´json:"alg"´
	}
	if err := json.Unmarshal(raw, &h); err != nil {
		return err
	}
	if h.Alg != "HS256" {
		return fmt.Errorf("alg %q not allowed", h.Alg)
	}
	return nil
}

func main() {
	forged := "eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9."
	fmt.Println(checkAlg(forged))
}
`,
        steps: [
          { line: 32, note: 'An attacker crafts a token: header `{"alg":"none"}`, claims `{"sub":"admin"}`, and an **empty** signature after the final dot.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged), changed: true }] }] },
          { line: 11, note: 'Split on dots. The trailing dot yields a third, empty part: the "signature".', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), { ...partsVar, changed: true }] }] },
          { line: 12, note: 'Three parts, so the shape check passes. Shape alone proves nothing.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), partsVar] }] },
          { line: 15, note: 'Decode the header from base64url (no padding).', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), partsVar, { ...rawVar, changed: true }, { name: 'err', type: 'error', value: '<nil>' }] }] },
          { line: 22, note: 'Parse the header JSON. The token claims its own algorithm is `none`.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), partsVar, rawVar, { name: 'h', type: 'struct{ Alg string }', value: '{none}', changed: true }] }] },
          { line: 25, note: 'The **server** decides the algorithm. Anything other than the one we issue is rejected before signature verification even starts. A library that trusted `alg` would skip verification for `none` and accept this token.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), partsVar, rawVar, { name: 'h', type: 'struct{ Alg string }', value: '{none}' }] }] },
          { line: 26, note: 'Return an error; the forged admin token goes nowhere.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }, { func: 'checkAlg', vars: [S(forged), partsVar, rawVar, { name: 'h', type: 'struct{ Alg string }', value: '{none}' }] }] },
          { line: 33, note: '`main` prints the error.', frames: [{ func: 'main', vars: [{ name: 'forged', type: 'string', value: JSON.stringify(forged) }] }], output: 'alg "none" not allowed\n' },
        ],
      },
    },
    caption: md(
      "Step through the first checks of a verifier. The header and claims are just base64url JSON that anyone can write; only the signature, checked with an algorithm **the server chose**, makes a token trustworthy.",
    ),
  },
  internals: md(
    "### Anatomy",
    fence(`base64url(header) . base64url(claims) . base64url(signature)

signature = HMAC-SHA256(key, base64url(header) + "." + base64url(claims))   // HS256`, 'text'),
    "The signature covers the **encoded** header and claims, exactly as sent. Base64url uses `-` and `_` instead of `+` and `/` and omits `=` padding: in Go that's `base64.RawURLEncoding`. The claims are signed, **not encrypted**: never put secrets or personal data you wouldn't show the user in a JWT.",
    "### Registered claims (RFC 7519, section 4.1)",
    "`iss` issuer, `sub` subject (user ID), `aud` audience (who the token is for), `exp` expiry and `nbf` not-before (Unix seconds), `iat` issued-at, `jti` unique token ID. A verifier must check signature **and** `exp`, and should check `iss` and `aud` so a token minted for another service isn't accepted by yours.",
    "### Algorithms",
    "**HS256**: one shared secret signs and verifies. Simple, fast, fine when the issuer and verifier are the same service. **RS256/ES256/EdDSA**: a private key signs, a public key verifies, so many services can verify without being able to mint tokens. Publish public keys via a JWKS endpoint and select them by the header's `kid`.",
    "### The classic pitfalls (RFC 8725, JWT Best Current Practices)",
    "- **alg none**: the spec allows unsecured tokens. A verifier that reads `alg` from the token and honors `none` accepts forgeries. Pin the expected algorithm(s).\n- **Algorithm confusion**: a server expecting RS256 is sent an HS256 token signed using the *public key* as the HMAC secret. A naive library verifies HMAC with the \"key\" it has, the public key, and accepts. Pinning the algorithm and the key type prevents it.\n- **Unchecked claims**: verifying the signature but not `exp`, `iss` or `aud`.\n- **Weak HMAC secrets**: HS256 tokens can be brute-forced offline if the secret is a dictionary word. Use 32+ random bytes.",
    "### Access and refresh tokens",
    "Because JWTs can't be revoked cheaply, keep **access tokens** short-lived (5–15 minutes). Pair them with a **refresh token**: an opaque random value stored server-side (hashed), sent only to the token endpoint, exchanged for a new access token and **rotated** on every use. Revoking a user means deleting their refresh tokens; their access token dies within minutes. Reuse of an already-rotated refresh token signals theft: revoke the whole family.",
    "### Where browsers keep tokens",
    "`localStorage` is readable by any script on the page, so one XSS bug leaks every token. For browser apps prefer an `HttpOnly`, `Secure`, `SameSite` cookie, which is the session-cookie design again. Bearer headers suit non-browser clients.",
  ),
  deepDive: md(
    "### The same with golang-jwt/jwt/v5 (static: third-party module)",
    fence(`import "github.com/golang-jwt/jwt/v5"

// Issue
claims := jwt.RegisteredClaims{
	Subject:   "user-42",
	Issuer:    "academy",
	Audience:  jwt.ClaimStrings{"api"},
	IssuedAt:  jwt.NewNumericDate(now),
	ExpiresAt: jwt.NewNumericDate(now.Add(15 * time.Minute)),
}
signed, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(key)

// Verify: pin the algorithm and require the claims you depend on
var got jwt.RegisteredClaims
_, err = jwt.ParseWithClaims(signed, &got,
	func(t *jwt.Token) (any, error) { return key, nil },
	jwt.WithValidMethods([]string{"HS256"}),
	jwt.WithIssuer("academy"),
	jwt.WithAudience("api"),
	jwt.WithExpirationRequired(),
	jwt.WithLeeway(30*time.Second),
)`),
    "`WithValidMethods` is the algorithm pin; without it, the key function must check `t.Method` itself. v5 validates `exp` and `nbf` by default when they are present (`iat` only if you add `jwt.WithIssuedAt()`); `WithExpirationRequired` also rejects tokens that have no `exp` at all.",
    "### Sessions or JWT?",
    "Choose server-side sessions when one application serves browsers and you want instant logout and small cookies. Choose JWT access tokens when several services must authenticate requests independently, or for machine clients, and keep them short-lived with server-side refresh tokens. Many systems use both: a session at the edge, short JWTs between internal services.",
  ),
  example: {
    runnable: true,
    code: signVerify + '\n' + go`
var ErrInvalid = errors.New("invalid token")

func Verify(token string, key []byte, now time.Time) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, ErrInvalid
	}
	// 1. Pin the algorithm: never let the token choose it.
	rawHeader, err := b64.DecodeString(parts[0])
	if err != nil {
		return Claims{}, ErrInvalid
	}
	var h struct {
		Alg string ´json:"alg"´
	}
	if json.Unmarshal(rawHeader, &h) != nil || h.Alg != "HS256" {
		return Claims{}, ErrInvalid
	}
	// 2. Check the signature before trusting any claim.
	sig, err := b64.DecodeString(parts[2])
	m := hmac.New(sha256.New, key)
	m.Write([]byte(parts[0] + "." + parts[1]))
	if err != nil || !hmac.Equal(sig, m.Sum(nil)) {
		return Claims{}, ErrInvalid
	}
	// 3. Decode and validate the claims.
	rawBody, err := b64.DecodeString(parts[1])
	var c Claims
	if err != nil || json.Unmarshal(rawBody, &c) != nil {
		return Claims{}, ErrInvalid
	}
	if c.Iss != "academy" || c.Exp == 0 || now.Unix() >= c.Exp {
		return Claims{}, fmt.Errorf("%w: expired or wrong issuer", ErrInvalid)
	}
	return c, nil
}

func main() {
	key := []byte("a-32-byte-secret-from-the-config")
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

	tok, _ := Sign(Claims{Sub: "user-42", Iss: "academy", Iat: now.Unix(), Exp: now.Add(15 * time.Minute).Unix()}, key)
	parts := strings.Split(tok, ".")
	for _, p := range parts[:2] {
		raw, _ := b64.DecodeString(p)
		fmt.Println(string(raw))
	}
	fmt.Println("signature:", parts[2])

	fmt.Println(Verify(tok, key, now))
	fmt.Println(Verify(tok, key, now.Add(time.Hour)))
	fmt.Println(Verify(tok, []byte("guessed-key"), now))

	none := b64.EncodeToString([]byte(´{"alg":"none"}´)) + "." + parts[1] + "."
	fmt.Println(Verify(none, key, now))
}
`,
    expectedOutput: `{"alg":"HS256","typ":"JWT"}
{"sub":"user-42","iss":"academy","exp":1767269700,"iat":1767268800}
signature: PL7or_K6oaUPcX8PXoUUA6rGLoeZxknvZsuchReSLkw
{user-42 academy 1767269700 1767268800} <nil>
{  0 0} invalid token: expired or wrong issuer
{  0 0} invalid token
{  0 0} invalid token`,
  },
  walkthrough: [
    { lines: [16, 21], text: "Claims as a Go struct with the registered names `sub`, `iss`, `exp`, `iat`. Times are Unix seconds (NumericDate)." },
    { lines: [23, 33], text: "`Sign` encodes a fixed header and the JSON claims with `RawURLEncoding`, then appends the HMAC-SHA256 of `header.claims`. That's all HS256 is." },
    { lines: [37, 52], text: "Verification starts with shape and the **algorithm pin**: the header must say HS256, the only algorithm this server issues." },
    { lines: [53, 59], text: "Recompute the HMAC over the received `header.claims` and compare with `hmac.Equal`. Nothing in the claims is trusted before this point." },
    { lines: [60, 69], text: "Decode the claims and validate them: right issuer, `exp` present and in the future. A real verifier would also check `aud` and `nbf` and allow a little clock skew." },
    { lines: [72, 82], text: "Decoding the first two parts shows the token is readable by anyone; the signature is the only protected part." },
    { lines: [84, 89], text: "Valid now; rejected an hour later; rejected with a guessed key; and the `alg: none` forgery (same claims, empty signature) is rejected by the pin." },
  ],
  mistakes: [
    {
      title: 'Trusting the token\'s alg header',
      wrong: go`
switch header.Alg {
case "HS256":
	ok = verifyHMAC(token, key)
case "none":
	ok = true // "unsecured JWT" per the spec
}`,
      right: go`
if header.Alg != "HS256" { // the server's choice, not the token's
	return ErrInvalid
}
ok = verifyHMAC(token, key)`,
      explanation: "The header is attacker-controlled. Honoring `none` accepts any forged claims; switching on `alg` with mixed key types enables algorithm confusion. Pin the algorithm (in golang-jwt: `jwt.WithValidMethods`).",
    },
    {
      title: 'Decoding claims without verifying',
      wrong: go`
payload, _ := base64.RawURLEncoding.DecodeString(strings.Split(tok, ".")[1])
json.Unmarshal(payload, &claims)
userID := claims.Sub // trusted?!`,
      right: go`
claims, err := Verify(tok, key, time.Now())
if err != nil {
	http.Error(w, "invalid token", http.StatusUnauthorized)
	return
}
userID := claims.Sub`,
      explanation: "Anyone can produce a base64 JSON payload. Claims are meaningful only after the signature and the time and issuer claims have been checked.",
    },
    {
      title: 'Long-lived access tokens',
      wrong: go`
Exp: now.Add(30 * 24 * time.Hour).Unix() // a month`,
      right: go`
Exp: now.Add(15 * time.Minute).Unix() // plus a rotating refresh token stored server-side`,
      explanation: "A stolen month-long JWT works for a month, and logout or a password change can't stop it without a server-side deny-list. Short access tokens bound the damage; revocation happens at the refresh step.",
    },
    {
      title: 'Using base64.StdEncoding',
      explanation: "JWT parts use base64url **without padding**. `StdEncoding` produces `+`, `/` and `=`, so your tokens won't interoperate, and decoding real tokens fails. Use `base64.RawURLEncoding`.",
    },
  ],
  bestPractices: [
    "Pin the accepted algorithm(s) and key; never let the token header decide.",
    "Verify the signature, then `exp` (required), `nbf`, `iss` and `aud`, with a small clock-skew leeway.",
    "Keep access tokens short-lived; use opaque, rotating, server-stored refresh tokens for longevity and revocation.",
    "Use 32+ random bytes for HS256 secrets, or asymmetric keys when other services only need to verify.",
    "Prefer HttpOnly cookies over localStorage in browsers, and server-side sessions when one app serves the browser.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about a JWT\'s claims is true?',
      options: [
        'They are encrypted with the signing key',
        'They can be read by anyone who has the token; the signature only prevents modification',
        'They can only be read by the issuing server',
        'They are hashed, so the original values can\'t be recovered',
      ],
      answer: 1,
      explanation: "The claims are base64url-encoded JSON. Signing (JWS) gives integrity; confidentiality requires encryption (JWE) or not putting sensitive data in the token.",
    },
    {
      kind: 'mcq',
      prompt: 'An API verifies RS256 tokens but uses a library that picks the algorithm from the token header. An attacker sends an HS256 token signed with the server\'s **public** key as the HMAC secret. What is this attack?',
      options: ['alg none', 'Algorithm confusion', 'Replay', 'Padding oracle'],
      answer: 1,
      explanation: "The verifier uses the public key bytes as an HMAC secret because the token said HS256, and the forged signature checks out. Pinning the algorithm (and key type) per key prevents it.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"encoding/base64"
	"fmt"
	"strings"
)

func main() {
	tok := "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiIsInJvbGUiOiJ1c2VyIn0.c2lnbmF0dXJl"
	parts := strings.Split(tok, ".")
	for _, p := range parts {
		b, err := base64.RawURLEncoding.DecodeString(p)
		fmt.Println(string(b), err)
	}
}
`,
      answer: `{"alg":"HS256"} <nil>
{"sub":"42","role":"user"} <nil>
signature <nil>`,
      explanation: "Every part decodes without any key: header and claims are plain JSON. (This \"signature\" is just base64 of the word, which is why decoding proves nothing; verification recomputes the HMAC.)",
    },
    {
      kind: 'findbug',
      prompt: 'This verifier checks the signature correctly. Which line still lets stolen tokens work forever?',
      code: go`
func authenticate(tok string) (Claims, error) {
	c, err := verifySignature(tok, key) // HS256 pinned, hmac.Equal
	if err != nil {
		return Claims{}, err
	}
	if c.Iss != "academy" {
		return Claims{}, ErrInvalid
	}
	if c.Exp != 0 && time.Now().Unix() >= c.Exp {
		return Claims{}, ErrExpired
	}
	return c, nil
}`,
      bugLines: [9],
      explanation: "Tokens without an `exp` claim skip the expiry check entirely. If anything ever issues such a token (a bug, a test tool), it never expires. Require `exp`: treat `c.Exp == 0` as invalid (golang-jwt: `jwt.WithExpirationRequired()`).",
    },
  ],
  exercises: [
    {
      id: 'l5-jwt-ex1',
      title: 'Verify HS256 tokens',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "`Sign` is given. Implement `Verify(token string, key []byte, now time.Time) (Claims, error)`. Return the claims and `nil` only if **all** of these hold; otherwise return `ErrInvalid` (wrapping is fine):",
        "1. exactly three dot-separated parts, each valid base64url (no padding);\n2. the header is JSON with `alg` equal to `\"HS256\"`, whatever the signature;\n3. the signature equals HMAC-SHA256(key, `part0.part1`), compared with `hmac.Equal`;\n4. the claims are valid JSON, `iss` is `\"academy\"`, `aud` is `\"api\"`, `exp` is present (non-zero) and `now` is before it.",
      ),
      starter: go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

var b64 = base64.RawURLEncoding

var ErrInvalid = errors.New("invalid token")

type Claims struct {
	Sub string ´json:"sub"´
	Iss string ´json:"iss"´
	Aud string ´json:"aud"´
	Exp int64  ´json:"exp"´
}

func Sign(c Claims, key []byte) string {
	header := b64.EncodeToString([]byte(´{"alg":"HS256","typ":"JWT"}´))
	body, _ := json.Marshal(c)
	input := header + "." + b64.EncodeToString(body)
	m := hmac.New(sha256.New, key)
	m.Write([]byte(input))
	return input + "." + b64.EncodeToString(m.Sum(nil))
}

func Verify(token string, key []byte, now time.Time) (Claims, error) {
	// TODO
	return Claims{}, ErrInvalid
}

func main() {
	key := []byte("0123456789abcdef0123456789abcdef")
	now := time.Unix(1_700_000_000, 0)
	tok := Sign(Claims{Sub: "u1", Iss: "academy", Aud: "api", Exp: now.Unix() + 60}, key)
	fmt.Println(Verify(tok, key, now))
}
`,
      solution: go`
package main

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

var b64 = base64.RawURLEncoding

var ErrInvalid = errors.New("invalid token")

type Claims struct {
	Sub string ´json:"sub"´
	Iss string ´json:"iss"´
	Aud string ´json:"aud"´
	Exp int64  ´json:"exp"´
}

func Sign(c Claims, key []byte) string {
	header := b64.EncodeToString([]byte(´{"alg":"HS256","typ":"JWT"}´))
	body, _ := json.Marshal(c)
	input := header + "." + b64.EncodeToString(body)
	m := hmac.New(sha256.New, key)
	m.Write([]byte(input))
	return input + "." + b64.EncodeToString(m.Sum(nil))
}

func Verify(token string, key []byte, now time.Time) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, ErrInvalid
	}
	rawHeader, err := b64.DecodeString(parts[0])
	if err != nil {
		return Claims{}, ErrInvalid
	}
	var h struct {
		Alg string ´json:"alg"´
	}
	if json.Unmarshal(rawHeader, &h) != nil || h.Alg != "HS256" {
		return Claims{}, ErrInvalid
	}
	sig, err := b64.DecodeString(parts[2])
	if err != nil {
		return Claims{}, ErrInvalid
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte(parts[0] + "." + parts[1]))
	if !hmac.Equal(sig, m.Sum(nil)) {
		return Claims{}, ErrInvalid
	}
	rawBody, err := b64.DecodeString(parts[1])
	if err != nil {
		return Claims{}, ErrInvalid
	}
	var c Claims
	if err := json.Unmarshal(rawBody, &c); err != nil {
		return Claims{}, ErrInvalid
	}
	if c.Iss != "academy" || c.Aud != "api" || c.Exp == 0 || now.Unix() >= c.Exp {
		return Claims{}, ErrInvalid
	}
	return c, nil
}

func main() {
	key := []byte("0123456789abcdef0123456789abcdef")
	now := time.Unix(1_700_000_000, 0)
	tok := Sign(Claims{Sub: "u1", Iss: "academy", Aud: "api", Exp: now.Unix() + 60}, key)
	fmt.Println(Verify(tok, key, now))
}
`,
      hints: [
        "`strings.Split(token, \".\")` must give exactly 3 parts. Decode each with `b64.DecodeString` (RawURLEncoding) and treat any error as invalid.",
        "Check `alg` **before** the signature; compute `hmac.New(sha256.New, key)` over `parts[0] + \".\" + parts[1]` and compare with `hmac.Equal`.",
        "Validate claims last: `Iss`, `Aud`, `Exp != 0` and `now.Unix() < Exp`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"strings"
	"testing"
	"time"
)

var key = []byte("0123456789abcdef0123456789abcdef")
var now = time.Unix(1_700_000_000, 0)

func good() Claims { return Claims{Sub: "u1", Iss: "academy", Aud: "api", Exp: now.Unix() + 60} }

// signWithHeader builds a correctly HMAC-signed token with an arbitrary header.
func signWithHeader(header string, c Claims) string {
	tok := Sign(c, key)
	parts := strings.Split(tok, ".")
	input := b64.EncodeToString([]byte(header)) + "." + parts[1]
	m := hmac.New(sha256.New, key)
	m.Write([]byte(input))
	return input + "." + b64.EncodeToString(m.Sum(nil))
}

func TestValid(t *testing.T) {
	c, err := Verify(Sign(good(), key), key, now)
	if err != nil || c != good() {
		t.Fatalf("got (%+v, %v), want (%+v, nil)", c, err, good())
	}
}

func TestRejects(t *testing.T) {
	tok := Sign(good(), key)
	parts := strings.Split(tok, ".")
	expired := good()
	expired.Exp = now.Unix()
	noExp := good()
	noExp.Exp = 0
	wrongIss := good()
	wrongIss.Iss = "evil"
	wrongAud := good()
	wrongAud.Aud = "billing"
	forgedBody := b64.EncodeToString([]byte(´{"sub":"admin","iss":"academy","aud":"api","exp":9999999999}´))

	cases := map[string]string{
		"wrong key":        Sign(good(), []byte("another-key-another-key-another!")),
		"two parts":        parts[0] + "." + parts[1],
		"four parts":       tok + ".x",
		"tampered claims":  parts[0] + "." + forgedBody + "." + parts[2],
		"alg none":         b64.EncodeToString([]byte(´{"alg":"none"}´)) + "." + parts[1] + ".",
		"alg HS512 header": signWithHeader(´{"alg":"HS512","typ":"JWT"}´, good()),
		"padded signature": tok + "=",
		"expired":          Sign(expired, key),
		"missing exp":      Sign(noExp, key),
		"wrong issuer":     Sign(wrongIss, key),
		"wrong audience":   Sign(wrongAud, key),
		"header not json":  signWithHeader("HS256", good()),
		"empty token":      "",
	}
	for name, tk := range cases {
		if _, err := Verify(tk, key, now); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
}
`,
      },
      expectedOutputDescription: 'Only correctly signed HS256 tokens with the right issuer, audience and a future exp verify; every forgery and malformed token is rejected.',
    },
  ],
  summary: [
    'A JWT is base64url(header).base64url(claims).signature; claims are readable by anyone.',
    'HS256 is HMAC-SHA256 over the first two encoded parts: crypto/hmac plus base64.RawURLEncoding.',
    'Pin the algorithm, verify the signature with hmac.Equal, then require exp and check iss and aud.',
    'JWTs are hard to revoke: keep access tokens short and use rotating server-side refresh tokens.',
    'golang-jwt/jwt/v5 does this with ParseWithClaims and options like WithValidMethods and WithExpirationRequired.',
    'For a single browser-facing app, server-side sessions are often the simpler, safer choice.',
  ],
  furtherReading: [
    { title: 'RFC 7519: JSON Web Token (JWT)', url: 'https://www.rfc-editor.org/rfc/rfc7519.html', kind: 'spec' },
    { title: 'RFC 8725: JSON Web Token Best Current Practices', url: 'https://www.rfc-editor.org/rfc/rfc8725.html', kind: 'spec' },
    { title: 'golang-jwt/jwt v5 package documentation', url: 'https://pkg.go.dev/github.com/golang-jwt/jwt/v5', kind: 'package' },
    { title: 'OWASP JSON Web Token Cheat Sheet (Java examples, general guidance)', url: 'https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html', kind: 'official' },
    { title: 'crypto/hmac package documentation', url: 'https://pkg.go.dev/crypto/hmac', kind: 'package' },
  ],
  thinking: {
    model:
      'A JWT is a signed statement the server made earlier and handed to the client: "this is user 42, valid until 10:15". It saves a lookup on every request, but you cannot take the statement back, so its lifetime is the length of your exposure.',
    questions: [
      'Do I actually need stateless tokens, or would a session lookup be fine?',
      'Which algorithm do I accept, and is it pinned on the server side?',
      'Which claims must be present and checked: exp, iss, aud?',
      'If this token leaks, how long can someone use it, and how do I stop them?',
      'Is anything in the claims something a stranger should not read?',
    ],
    approach: [
      'Decide whether JWTs earn their place: many services, third-party verification, or no shared session store.',
      'Pin the algorithm and key on the server; ignore what the header asks for.',
      'Verify the signature first, then require exp and check iss and aud, in that order.',
      'Keep access tokens short-lived and pair them with rotating, revocable refresh tokens stored server-side.',
      'Use a maintained library in production and test it with expired, wrong-audience and tampered tokens.',
    ],
    rulesOfThumb: [
      'Never trust the token\'s own alg header.',
      'Claims are public; base64url is encoding, not encryption.',
      'Minutes for access tokens, longer for refresh tokens that the server can revoke.',
      'For a single browser app with one backend, server-side sessions are usually simpler and safer.',
    ],
    misconceptions: [
      {
        myth: 'JWTs are encrypted, so claims are private.',
        reality: 'Standard signed JWTs (JWS) are only signed; anyone can decode the claims.',
      },
      {
        myth: 'Logging out deletes the JWT.',
        reality: 'Deleting it on the client does not invalidate copies; the token stays valid until exp unless you keep a server-side denylist.',
      },
    ],
    models: ['think-like-an-attacker', 'name-the-tradeoff', 'where-is-the-state'],
  },
}
