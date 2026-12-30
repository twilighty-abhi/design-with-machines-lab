import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"time"
)

// PKCE S256 (RFC 7636): challenge = BASE64URL(SHA256(verifier)), no padding.
func Challenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// ---- A toy authorization server: just enough state to show the checks ----

type grant struct {
	clientID, redirectURI, challenge, nonce, sub string
	used                                         bool
}

type AuthServer struct{ codes map[string]*grant }

var errInvalidGrant = errors.New("invalid_grant")

// Token is the token endpoint: it exchanges a code for tokens.
func (as *AuthServer) Token(code, clientID, redirectURI, verifier string) (IDClaims, error) {
	g, ok := as.codes[code]
	if !ok || g.used || g.clientID != clientID || g.redirectURI != redirectURI {
		return IDClaims{}, errInvalidGrant
	}
	if subtle.ConstantTimeCompare([]byte(Challenge(verifier)), []byte(g.challenge)) != 1 {
		return IDClaims{}, errInvalidGrant // proof of possession failed
	}
	g.used = true // codes are single-use
	return IDClaims{Iss: "https://auth.example.com", Sub: g.sub, Aud: []string{clientID},
		Exp: time.Date(2026, 3, 1, 12, 10, 0, 0, time.UTC).Unix(), Nonce: g.nonce}, nil
}

// ---- The client (relying party) ----

// IDClaims are the ID token's claims AFTER its signature was verified with the
// issuer's published keys (JWKS); that step is left to a library.
type IDClaims struct {
	Iss   string
	Sub   string
	Aud   []string
	Azp   string
	Exp   int64
	Nonce string
}

func ValidateID(c IDClaims, issuer, clientID, nonce string, now time.Time) error {
	switch {
	case c.Iss != issuer:
		return errors.New("wrong issuer")
	case !slices.Contains(c.Aud, clientID):
		return errors.New("token not issued for this client")
	case len(c.Aud) > 1 && c.Azp != clientID:
		return errors.New("azp does not match")
	case now.Unix() >= c.Exp:
		return errors.New("expired")
	case c.Nonce != nonce:
		return errors.New("nonce mismatch (possible replay)")
	}
	return nil
}

func main() {
	now := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	// Values from RFC 7636 Appendix B; real ones come from crypto/rand per login.
	verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	state, nonce := "af0ifjsldkj", "n-0S6_WzA2Mj"
	fmt.Println("challenge:", Challenge(verifier))

	// 1. Redirect the browser to the authorization endpoint.
	q := url.Values{
		"response_type":         {"code"},
		"client_id":             {"shop-web"},
		"redirect_uri":          {"https://shop.example/callback"},
		"scope":                 {"openid email"},
		"state":                 {state},
		"nonce":                 {nonce},
		"code_challenge":        {Challenge(verifier)},
		"code_challenge_method": {"S256"},
	}
	fmt.Println("authorize?" + q.Encode())

	// 2. The user logs in; the server stores the grant and redirects back with a code.
	as := &AuthServer{codes: map[string]*grant{"SplxlOBeZQ": {clientID: "shop-web",
		redirectURI: "https://shop.example/callback", challenge: q.Get("code_challenge"),
		nonce: nonce, sub: "user-42"}}}
	cb, _ := url.Parse("https://shop.example/callback?code=SplxlOBeZQ&state=af0ifjsldkj")

	// 3. Callback: state must match what we stored in the user's session.
	if cb.Query().Get("state") != state {
		fmt.Println("state mismatch: reject")
		return
	}

	// An attacker who intercepted the code cannot redeem it without the verifier.
	_, err := as.Token("SplxlOBeZQ", "shop-web", "https://shop.example/callback", "attacker-guess")
	fmt.Println("stolen code, wrong verifier:", err)

	claims, err := as.Token(cb.Query().Get("code"), "shop-web", "https://shop.example/callback", verifier)
	fmt.Println("exchange:", claims.Sub, err)
	_, err = as.Token("SplxlOBeZQ", "shop-web", "https://shop.example/callback", verifier)
	fmt.Println("replayed code:", err)

	// 4. Validate the ID token claims before logging the user in.
	fmt.Println("id token:", ValidateID(claims, "https://auth.example.com", "shop-web", nonce, now))
	fmt.Println("other client:", ValidateID(claims, "https://auth.example.com", "admin-app", nonce, now))
	fmt.Println("later:", ValidateID(claims, "https://auth.example.com", "shop-web", nonce, now.Add(time.Hour)))
}
`

const idStarterHead = `package main

import (
	"errors"
	"fmt"
	"slices"
	"time"
)

// Claims of an ID token whose signature has ALREADY been verified.
// Times are seconds since the Unix epoch; 0 means "absent".
type Claims struct {
	Iss   string
	Sub   string
	Aud   []string
	Azp   string
	Exp   int64
	Nbf   int64
	Nonce string
}

type Expect struct {
	Issuer   string
	ClientID string
	Nonce    string        // the nonce stored in this user's session before the redirect
	Leeway   time.Duration // allowed clock skew
}

var (
	ErrIssuer      = errors.New("unexpected issuer")
	ErrSubject     = errors.New("missing subject")
	ErrAudience    = errors.New("audience does not include this client")
	ErrAzp         = errors.New("authorized party does not match")
	ErrExpired     = errors.New("token expired")
	ErrNotYetValid = errors.New("token not yet valid")
	ErrNonce       = errors.New("nonce mismatch")
)

// Validate checks, in this order:
//  1. Iss equals want.Issuer exactly                       -> ErrIssuer
//  2. Sub is not empty                                     -> ErrSubject
//  3. Aud contains want.ClientID                           -> ErrAudience
//  4. if len(Aud) > 1 or Azp != "": Azp equals ClientID    -> ErrAzp
//  5. Exp is present and now < Exp + Leeway                -> ErrExpired
//  6. if Nbf is present: now >= Nbf - Leeway               -> ErrNotYetValid
//  7. Nonce equals want.Nonce                              -> ErrNonce
func Validate(c Claims, want Expect, now time.Time) error {
`

const idMain = `
func main() {
	now := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	c := Claims{Iss: "https://auth.example.com", Sub: "user-42", Aud: []string{"shop-web"},
		Exp: now.Add(5 * time.Minute).Unix(), Nonce: "n-1"}
	want := Expect{Issuer: "https://auth.example.com", ClientID: "shop-web", Nonce: "n-1", Leeway: 30 * time.Second}
	fmt.Println(Validate(c, want, now))
	fmt.Println(Validate(c, want, now.Add(10*time.Minute)))
}
`

const idStarter = idStarterHead + `	// TODO: implement the seven checks above, returning the first failure.
	_ = slices.Contains[[]string]
	return nil
}
` + idMain

const idSolution = idStarterHead + `	switch {
	case c.Iss != want.Issuer:
		return ErrIssuer
	case c.Sub == "":
		return ErrSubject
	case !slices.Contains(c.Aud, want.ClientID):
		return ErrAudience
	case (len(c.Aud) > 1 || c.Azp != "") && c.Azp != want.ClientID:
		return ErrAzp
	case c.Exp == 0 || !now.Before(time.Unix(c.Exp, 0).Add(want.Leeway)):
		return ErrExpired
	case c.Nbf != 0 && now.Before(time.Unix(c.Nbf, 0).Add(-want.Leeway)):
		return ErrNotYetValid
	case c.Nonce != want.Nonce:
		return ErrNonce
	}
	return nil
}
` + idMain

const idTest = `package main

import (
	"errors"
	"testing"
	"time"
)

var (
	t0   = time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	want = Expect{Issuer: "https://auth.example.com", ClientID: "shop-web", Nonce: "n-1", Leeway: 30 * time.Second}
)

func good() Claims {
	return Claims{Iss: "https://auth.example.com", Sub: "user-42", Aud: []string{"shop-web"},
		Exp: t0.Add(5 * time.Minute).Unix(), Nonce: "n-1"}
}

func expect(t *testing.T, name string, c Claims, now time.Time, wantErr error) {
	t.Helper()
	err := Validate(c, want, now)
	if wantErr == nil && err != nil {
		t.Fatalf("%s: Validate = %v, want nil", name, err)
	}
	if wantErr != nil && !errors.Is(err, wantErr) {
		t.Fatalf("%s: Validate = %v, want %v", name, err, wantErr)
	}
}

func TestValid(t *testing.T) { expect(t, "valid token", good(), t0, nil) }

func TestIssuerAndSubject(t *testing.T) {
	c := good()
	c.Iss = "https://auth.example.com/" // trailing slash: not an exact match
	expect(t, "issuer with trailing slash", c, t0, ErrIssuer)
	c = good()
	c.Sub = ""
	expect(t, "empty sub", c, t0, ErrSubject)
}

func TestAudienceAndAzp(t *testing.T) {
	c := good()
	c.Aud = []string{"admin-app"}
	expect(t, "other audience", c, t0, ErrAudience)
	c.Aud = []string{"admin-app", "shop-web"}
	expect(t, "multiple audiences without azp", c, t0, ErrAzp)
	c.Azp = "admin-app"
	expect(t, "azp of another client", c, t0, ErrAzp)
	c.Azp = "shop-web"
	expect(t, "multiple audiences with our azp", c, t0, nil)
	c = good()
	c.Azp = "admin-app"
	expect(t, "single audience but foreign azp", c, t0, ErrAzp)
}

func TestExpiryWithLeeway(t *testing.T) {
	c := good()
	exp := time.Unix(c.Exp, 0)
	expect(t, "just after exp, inside leeway", c, exp.Add(29*time.Second), nil)
	expect(t, "exactly exp+leeway", c, exp.Add(30*time.Second), ErrExpired)
	c.Exp = 0
	expect(t, "missing exp", c, t0, ErrExpired)
}

func TestNotBefore(t *testing.T) {
	c := good()
	c.Nbf = t0.Add(time.Minute).Unix()
	expect(t, "nbf one minute in the future", c, t0, ErrNotYetValid)
	expect(t, "nbf within leeway", c, t0.Add(30*time.Second), nil)
}

func TestNonce(t *testing.T) {
	c := good()
	c.Nonce = "n-attacker"
	expect(t, "wrong nonce", c, t0, ErrNonce)
}
`

const pkceStarter = `package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
)

// ValidVerifier reports whether v is a legal PKCE code_verifier (RFC 7636 §4.1):
// 43 to 128 characters, each one of A-Z a-z 0-9 - . _ ~
func ValidVerifier(v string) bool {
	// TODO
	return true
}

// Challenge returns the S256 code_challenge: BASE64URL(SHA256(verifier)), no padding.
func Challenge(verifier string) string {
	// TODO
	_ = sha256.Sum256
	_ = base64.RawURLEncoding
	return verifier
}

// Check is what the token endpoint does: the verifier must be valid and its
// challenge must equal the stored challenge (compared in constant time).
func Check(verifier, storedChallenge string) bool {
	// TODO
	_ = subtle.ConstantTimeCompare
	return verifier == storedChallenge
}

func main() {
	v := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	fmt.Println(Challenge(v))
	fmt.Println(Check(v, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"))
}
`

const pkceSolution = `package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
)

// ValidVerifier reports whether v is a legal PKCE code_verifier (RFC 7636 §4.1):
// 43 to 128 characters, each one of A-Z a-z 0-9 - . _ ~
func ValidVerifier(v string) bool {
	if len(v) < 43 || len(v) > 128 {
		return false
	}
	for i := 0; i < len(v); i++ {
		c := v[i]
		ok := c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' ||
			c == '-' || c == '.' || c == '_' || c == '~'
		if !ok {
			return false
		}
	}
	return true
}

// Challenge returns the S256 code_challenge: BASE64URL(SHA256(verifier)), no padding.
func Challenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// Check is what the token endpoint does: the verifier must be valid and its
// challenge must equal the stored challenge (compared in constant time).
func Check(verifier, storedChallenge string) bool {
	if !ValidVerifier(verifier) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(Challenge(verifier)), []byte(storedChallenge)) == 1
}

func main() {
	v := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	fmt.Println(Challenge(v))
	fmt.Println(Check(v, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"))
}
`

const pkceTest = `package main

import (
	"strings"
	"testing"
)

const (
	rfcVerifier  = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	rfcChallenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
)

func TestChallengeRFC7636AppendixB(t *testing.T) {
	if got := Challenge(rfcVerifier); got != rfcChallenge {
		t.Fatalf("Challenge = %q, want %q (RFC 7636 Appendix B)", got, rfcChallenge)
	}
}

func TestValidVerifier(t *testing.T) {
	cases := map[string]bool{
		rfcVerifier:                   true,
		strings.Repeat("a", 43):       true,
		strings.Repeat("Z", 128):      true,
		strings.Repeat("a", 42):       false,
		strings.Repeat("a", 129):      false,
		strings.Repeat("a", 42) + "~": true,
		strings.Repeat("a", 42) + "+": false,
		strings.Repeat("a", 42) + "/": false,
		strings.Repeat("a", 42) + " ": false,
		strings.Repeat("a", 42) + "é": false,
	}
	for v, want := range cases {
		if got := ValidVerifier(v); got != want {
			t.Errorf("ValidVerifier(%q) = %v, want %v", v, got, want)
		}
	}
}

func TestCheck(t *testing.T) {
	if !Check(rfcVerifier, rfcChallenge) {
		t.Fatal("Check rejected the RFC test vector")
	}
	if Check(rfcChallenge, rfcChallenge) {
		t.Fatal("Check accepted the challenge itself as the verifier")
	}
	if Check(strings.Repeat("a", 43), rfcChallenge) {
		t.Fatal("Check accepted a different verifier")
	}
	short := "abc"
	if Check(short, Challenge(short)) {
		t.Fatal("Check accepted a verifier shorter than 43 characters")
	}
}
`

export const lesson: Lesson = {
  id: 'b7-sec-oauth-oidc',
  moduleId: 'b7-m5-identity',
  title: 'OAuth 2.0 and OpenID Connect',
  minutes: 26,
  objectives: [
    'Name the OAuth 2.0 roles and explain why OAuth is delegated authorization, not authentication',
    'Walk through the authorization-code flow with PKCE, including state, redirect URI matching and the back-channel token exchange',
    'Explain what OpenID Connect adds (the ID token, the openid scope, UserInfo) and validate an ID token\'s iss, aud, azp, exp and nonce',
    'Pick the right grant for browser apps, mobile apps and service-to-service calls, and know which grants are deprecated',
  ],
  skills: ['security', 'backend'],
  intro: md(
    "Before OAuth, an app that wanted your photos from another site asked for **your password** to that site. It then had full access forever, and you could only revoke it by changing your password everywhere. **OAuth 2.0** (RFC 6749) fixes this with **delegated authorization**: you approve a limited request on the provider's own login page, and the app receives an **access token** scoped to just what you approved (`scope=photos.read`), which you can revoke without touching your password.",
    "OAuth answers \"may this app call this API on the user's behalf?\" It does **not** tell the app who the user is: an access token is meant for the API, not for the app to read. **OpenID Connect (OIDC)** is a thin identity layer on top: request the `openid` scope and the authorization server also returns an **ID token**, a signed JWT whose audience is the app and which says who logged in, when and how. \"Sign in with ...\" buttons are OIDC.",
    "The flow to use for almost every case today is the **authorization-code flow with PKCE**. This lesson walks through it message by message, then shows the checks an app must do so that a stolen code, a forged callback or a replayed ID token does not log an attacker in.",
  ),
  analogy: md(
    "A hotel valet key. You (the **resource owner**) do not hand the valet (**client**) your house keys; you go to the front desk (**authorization server**), show your ID, and ask for a key that only opens the car (**scope**) for tonight (**expiry**). The car (**resource server**) accepts that key and nothing else. **PKCE** is a secret you whisper to the desk when you ask, which the valet must repeat when collecting the key, so someone who overhears the ticket number cannot claim it. **OIDC** adds a signed note from the desk to the valet: \"this is guest 42, checked in at 19:03\".",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['GET /login', 'GET /callback', 'GET /api/orders'], middleware: ['logging', 'auth'] } },
    caption: md(
      "Simulation (model). On the client's server, `/login` redirects to the authorization server, `/callback` receives the code and exchanges it, and the `auth` middleware guards `/api/orders` using the session created after the ID token was validated.",
    ),
  },
  internals: md(
    "### Roles (RFC 6749 §1.1)",
    "- **Resource owner**: the user.\n- **Client**: the app that wants access. *Confidential* clients (a server-side web app) can keep a secret; *public* clients (single-page apps, mobile apps, CLIs) cannot, because anything shipped to a device can be extracted.\n- **Authorization server (AS)**: authenticates the user, asks for consent, issues tokens (Google, Microsoft Entra ID, Okta, Auth0, Keycloak...).\n- **Resource server (RS)**: the API that accepts access tokens.",
    "### Authorization-code flow with PKCE, step by step",
    "1. The client creates a random `code_verifier` (43 to 128 characters) and its `code_challenge = BASE64URL(SHA256(verifier))` (RFC 7636, method `S256`), plus a random `state` (and for OIDC a random `nonce`). It stores all three in the user's pre-login session.\n2. **Front channel**: the browser is redirected to the AS's authorization endpoint with `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`.\n3. The user authenticates and consents **on the AS's page** (the client never sees the password).\n4. The AS redirects back to `redirect_uri?code=...&state=...`. The client checks that `state` equals the stored value (CSRF protection for the callback).\n5. **Back channel**: the client POSTs to the token endpoint with `grant_type=authorization_code`, the `code`, the same `redirect_uri`, its client authentication (if confidential), and the `code_verifier`. The AS checks that the code is unused and unexpired, was issued to this client for this redirect URI, and that `SHA256(verifier)` matches the stored challenge.\n6. The AS returns an access token (and optionally a refresh token, and an ID token for OIDC). The front channel only ever carried the short-lived, single-use code.",
    "### Why PKCE",
    "Codes travel through the browser: redirects, history, logs, other apps on a phone registered for the same URL scheme. PKCE binds the code to the instance that started the flow; a stolen code is useless without the verifier, which never left the client. RFC 9700 (OAuth 2.0 Security Best Current Practice, January 2025) says public clients **MUST** use PKCE and recommends it for confidential clients too; it also prevents authorization-code injection.",
    "### OpenID Connect: the ID token",
    "With `scope=openid`, the token response includes an `id_token`. The client must validate it (OpenID Connect Core 1.0 §3.1.3.7):",
    "- Verify the **signature** with the AS's keys from its JWKS (discovered via `/.well-known/openid-configuration`), with the algorithm you expect.\n- `iss` exactly equals the expected issuer.\n- `aud` contains your `client_id`, and the token is rejected if it lists other audiences you do not trust. If an `azp` (authorized party) claim is present, it should equal your `client_id`. The original 2014 text also required `azp` whenever `aud` had several values; errata set 2 (2023) relaxed that, but many clients (including this lesson's code) keep the stricter rule.\n- `exp` is in the future (`iat` and `nbf` sanity-checked with small leeway).\n- `nonce` equals the one you stored for this login, which stops replay of an ID token from another session.\n- Then use `sub` (together with `iss`) as the stable user key. Email addresses change and may be unverified; check `email_verified` before trusting `email`.",
    "### Which grant for which client",
    "- **Web app with a backend, SPA, mobile, desktop**: authorization code + PKCE. For SPAs, a backend-for-frontend that keeps tokens server-side is the most robust option.\n- **Service to service, no user**: **client credentials** (`grant_type=client_credentials`), with the service authenticating by secret, private-key JWT or mTLS.\n- **Devices without a browser (TV, CLI)**: the device authorization grant (RFC 8628).\n- **Deprecated**: the **implicit** grant (tokens in the URL fragment; RFC 9700 says clients SHOULD NOT use it) and the **resource owner password credentials** grant (RFC 9700 §2.4: MUST NOT be used). The **OAuth 2.1** draft, which consolidates these practices, is still an IETF Internet-Draft at the time of writing and drops both grants.",
  ),
  deepDive: md(
    "### Exact redirect URI matching",
    "If the AS accepts any redirect URI that merely *starts with* a registered one, an attacker can craft a link whose `redirect_uri` points at a page they control (or an open redirect on your site) and receive the code. RFC 9700 requires **exact string matching** of redirect URIs (with a narrow exception for localhost ports in native apps).",
    "### Access tokens at the resource server",
    "An access token is for the API. The RS checks it either locally (JWT access tokens per RFC 9068: signature, `iss`, `aud` = this API, `exp`, then `scope`) or by asking the AS (token introspection, RFC 7662). Clients should treat access tokens as opaque strings and never parse them; their format is a contract between the AS and the RS.",
    "### Sender-constrained tokens",
    "A bearer token works for whoever holds it. **Sender-constrained** tokens are bound to a key the client proves it holds on every request: mutual-TLS-bound tokens (RFC 8705) or DPoP (RFC 9449). RFC 9700 recommends them, especially for refresh tokens of public clients (the alternative it allows is refresh-token rotation).",
    "### Scopes are coarse",
    "`scope` limits what the **client** may do on the user's behalf (`orders.read`). It does not replace authorization inside the API: a token with `orders.read` still only reads **this user's** orders, which the API must check per object (see the authorization-models lesson).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Authorization-code flow with PKCE (OIDC)',
        design: {
          nodes: [
            { id: 'browser', kind: 'client', label: 'Browser (user)', x: 100, y: 300 },
            { id: 'app', kind: 'go-service', label: 'shop-web (client)', x: 420, y: 160, config: { type: 'confidential', stores: 'state, nonce, verifier in pre-login session' } },
            { id: 'as', kind: 'external-api', label: 'Authorization server', x: 420, y: 460, config: { endpoints: '/authorize, /token, /jwks', 'redirect match': 'exact' } },
            { id: 'rs', kind: 'microservice', label: 'orders API (resource server)', x: 780, y: 160, config: { checks: 'sig, iss, aud=orders-api, exp, scope' } },
            { id: 'sess', kind: 'redis', label: 'Session store', x: 780, y: 360 },
          ],
          edges: [
            { id: 'b-app', from: 'browser', to: 'app', protocol: 'https', label: 'front channel' },
            { id: 'b-as', from: 'browser', to: 'as', protocol: 'https', label: 'login + consent' },
            { id: 'app-as', from: 'app', to: 'as', protocol: 'https', label: 'back channel: /token' },
            { id: 'app-rs', from: 'app', to: 'rs', protocol: 'https', label: 'Bearer access token' },
            { id: 'app-sess', from: 'app', to: 'sess', protocol: 'redis' },
          ],
          flows: [
            {
              id: 'code-flow',
              name: 'Sign in and call the API',
              steps: [
                { edge: 'b-app', note: 'GET /login: the app creates state, nonce and code_verifier and stores them in a pre-login session.' },
                { edge: 'app-sess' },
                { edge: 'b-app', reverse: true, note: '302 to /authorize with code_challenge=S256(verifier), state, nonce, exact redirect_uri.' },
                { edge: 'b-as', note: 'The user authenticates and consents on the authorization server, never on the app.' },
                { edge: 'b-as', reverse: true, note: '302 back to /callback?code=...&state=...' },
                { edge: 'b-app', note: 'The app checks state, then redeems the code.' },
                { edge: 'app-as', note: 'POST /token with code, redirect_uri, client auth and code_verifier.' },
                { edge: 'app-as', reverse: true, note: 'Access token (+ refresh token) + ID token. The app validates the ID token: signature, iss, aud, exp, nonce.' },
                { edge: 'app-sess', note: 'New session ID issued (rotation at login) mapping to sub and the tokens.' },
                { edge: 'b-app', reverse: true, note: 'Set-Cookie: HttpOnly; Secure; SameSite=Lax. Tokens never reach the browser.' },
                { edge: 'app-rs', note: 'Later: the app calls the API with the access token; the API validates it for its own audience.' },
                { edge: 'app-rs', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "A backend-for-frontend: the browser only ever holds a session cookie and briefly sees the one-time code. The code exchange happens on the back channel, bound to the original request by PKCE. The resource server validates the access token independently for its own audience.",
    ),
  },
  tradeoffs: md(
    "### Run your own authorization server or use a provider?",
    "A managed identity provider (or a mature open-source server such as Keycloak) gives you MFA, account recovery, key rotation, discovery, audits and years of hardening. Writing an AS yourself is a large security surface; do it only if identity is your product. What you always own is the **client** side: correct flows, validation and session handling.",
    "### Tokens in the browser vs a backend-for-frontend",
    "A pure SPA that holds tokens in JavaScript is simpler to deploy but exposes tokens to any XSS. A BFF keeps tokens server-side and gives the browser an `HttpOnly` session cookie; it costs a server component and CSRF protection for its own endpoints. For sensitive data, the BFF is the safer default.",
    "### JWT access tokens vs opaque tokens with introspection",
    "JWT access tokens are verified locally (fast, no AS dependency per request) but cannot be revoked before `exp`. Opaque tokens with introspection are revocable and keep claims private, at the cost of a call (cacheable for a short time). Many systems use short-lived JWTs for internal APIs and introspection for high-risk ones.",
    "### Scopes vs fine-grained permissions",
    "Scopes describe what a **client** may do; they are coarse and visible to users on consent screens. Do not encode every permission as a scope; keep object-level and role-based decisions in the API's own authorization layer.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `challenge: E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
authorize?client_id=shop-web&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&nonce=n-0S6_WzA2Mj&redirect_uri=https%3A%2F%2Fshop.example%2Fcallback&response_type=code&scope=openid+email&state=af0ifjsldkj
stolen code, wrong verifier: invalid_grant
exchange: user-42 <nil>
replayed code: invalid_grant
id token: <nil>
other client: token not issued for this client
later: expired`,
  },
  walkthrough: [
    { lines: [14, 18], text: "PKCE `S256`: SHA-256 of the verifier, base64url-encoded **without padding**. With the verifier from RFC 7636 Appendix B, the first output line matches the RFC's published challenge exactly." },
    { lines: [20, 29], text: "A toy authorization server stores, per issued code, the client, the exact redirect URI, the PKCE challenge, the OIDC nonce and the user. `invalid_grant` is the error code RFC 6749 defines for bad codes and failed verifier checks." },
    { lines: [31, 43], text: "The token endpoint: an unknown or already-used code, another client, or a different redirect URI is rejected. Then the proof of possession: hash the presented verifier and compare it with the stored challenge in constant time. Only then is the code marked used (single use) and tokens issued." },
    { lines: [45, 56], text: "The client's view of the ID token **after** signature verification. Verifying the signature against the issuer's JWKS needs public-key crypto and key discovery, which a library handles; the claim checks that follow are the part apps most often get wrong." },
    { lines: [58, 72], text: "Claim validation per OIDC Core: exact issuer, our client ID in `aud`, `azp` equal to our client ID when there are several audiences (a conservative policy; see the ID token section above), not expired, and the `nonce` we stored for this login." },
    { lines: [74, 92], text: "Starting the flow: verifier, `state` and `nonce` would come from `crypto/rand` and be saved in the pre-login session. `url.Values.Encode` sorts keys, so the authorization URL printed is deterministic." },
    { lines: [94, 104], text: "After login the AS redirects back with `code` and `state`. The callback first checks that `state` matches the session's value; a mismatch means the callback was not started by this browser (login CSRF) and must be rejected." },
    { lines: [106, 113], text: "An intercepted code redeemed with a guessed verifier fails. The legitimate exchange with the real verifier succeeds, and a second use of the same code fails because codes are single-use." },
    { lines: [115, 118], text: "The ID token is accepted by `shop-web`, rejected by a different client (`aud` mismatch: a token minted for one app must not log you into another), and rejected an hour later (expired)." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. On line 98 change the callback's `state=af0ifjsldkj` to `state=evil`. The program prints `state mismatch: reject` and stops: this is what blocks an attacker from feeding their own code into your callback (login CSRF).\n2. In `Token` remove the `ConstantTimeCompare` check (lines 37 to 39). The `stolen code, wrong verifier` line now succeeds and the legitimate exchange fails with `invalid_grant`, because the attacker redeemed the code first. That is exactly the interception attack PKCE exists to stop.\n3. In `ValidateID` delete the `nonce` case and call `ValidateID(claims, ..., \"a-different-nonce\", now)`. The ID token is accepted even though it was not issued for this login attempt: an ID token captured elsewhere could be replayed.\n4. Change `g.redirectURI != redirectURI` to `!strings.HasPrefix(redirectURI, g.redirectURI)` (add the import) and redeem with `https://shop.example/callback/../logout?next=https://evil.example`. Prefix matching accepts it, although after path normalization it points at a different page that redirects onwards. At the authorization endpoint, that is how a code ends up on an attacker's server, which is why the BCP requires exact matching.",
    ),
  },
  production: md(
    "- **Use a certified library** on the client (for Go, `golang.org/x/oauth2` for the OAuth flow, which can also generate PKCE verifiers, plus an OIDC library such as `github.com/coreos/go-oidc` for discovery, JWKS caching and ID token verification). Hand-written flows usually miss a check.\n- **Discovery and key rotation**: read endpoints and `jwks_uri` from `/.well-known/openid-configuration`; cache keys and refetch on an unknown `kid`, so key rotation at the provider does not break logins.\n- **Store `state`, `nonce` and the verifier server-side** (or in an encrypted, signed, short-lived cookie) and delete them after the callback, so each can be used once.\n- **Register exact redirect URIs**, one per environment; never wildcard them.\n- **Request the minimum scopes**; users see them on the consent screen, and a leaked token can do only that much.\n- **Clock skew**: allow a small leeway (seconds to a minute) for `exp`, `nbf` and `iat`, and run NTP everywhere.\n- **Logout**: ending your session is not ending the provider's session. OIDC defines RP-initiated logout and back-channel logout if you need single sign-out.\n- **Monitor** token endpoint errors (`invalid_grant` spikes), ID token validation failures, and refresh-token reuse.",
  ),
  mistakes: [
    {
      title: 'Using an access token as proof of login',
      wrong: `// "Sign in with X": the app receives an access token and asks the
// UserInfo/profile API who it belongs to, then logs that user in.
profile := fetchProfile(accessToken)
loginAs(profile.ID)`,
      right: `// Use OIDC: validate the ID token (signature, iss, aud == our client_id,
// exp, nonce) and log in the sub it names.
claims, err := verifier.Verify(ctx, rawIDToken)`,
      explanation: "An access token says some client may call an API; it is not addressed to your app. Any other app the user authorized can replay **its** access token to your endpoint, and you would log them in as the user. The ID token has your `client_id` in `aud` and the `nonce` of this login, which is what makes it safe to use for authentication.",
    },
    {
      title: 'Skipping the state check on the callback',
      wrong: `code := r.URL.Query().Get("code")
tok, err := conf.Exchange(ctx, code)`,
      right: `if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("state")), []byte(sess.State)) != 1 {
	http.Error(w, "invalid state", http.StatusBadRequest)
	return
}
tok, err := conf.Exchange(ctx, r.URL.Query().Get("code"), oauth2.VerifierOption(sess.Verifier))`,
      explanation: "Without `state` (or PKCE), an attacker can make a victim's browser complete a login with the **attacker's** code, so the victim ends up signed in to the attacker's account and may save data into it (login CSRF). Always bind the callback to the browser session that started the flow.",
    },
    {
      title: 'Using the implicit or password grant in new code',
      wrong: `response_type=token          // implicit: token in the URL fragment
grant_type=password          // app collects the user's password`,
      right: `response_type=code + code_challenge_method=S256   // authorization code + PKCE`,
      explanation: "The implicit grant leaks tokens through URLs and history and cannot be sender-constrained; the password grant hands the user's credentials to the client and cannot support MFA or federated login. RFC 9700 says clients SHOULD NOT use implicit and MUST NOT use the password grant.",
    },
    {
      title: 'Identifying users by email',
      wrong: `user := db.FindByEmail(claims.Email) // email from any provider, unverified`,
      right: `user := db.FindByIssuerSubject(claims.Iss, claims.Sub)`,
      explanation: "Emails can change, be reassigned and, at some providers, be unverified. `sub` is unique and stable **within an issuer**, so the pair (`iss`, `sub`) is the right key. Link accounts by email only when `email_verified` is true and the issuer is trusted for that domain.",
    },
  ],
  bestPractices: [
    "Use the authorization-code flow with PKCE (S256) for every user-facing client; use client credentials for service-to-service calls.",
    "Bind each login to the browser with `state`, `nonce` and the PKCE verifier stored server-side, and use each only once.",
    "Validate ID tokens fully: signature with a pinned algorithm, exact `iss`, `aud` contains your client ID (and `azp` when there are several), `exp`, `nonce`.",
    "Identify users by (`iss`, `sub`), never by email alone; treat access tokens as opaque in the client.",
    "Keep tokens out of the browser where you can (backend-for-frontend); register exact redirect URIs and request minimal scopes.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "What does **PKCE** protect against?",
      options: [
        'Phishing of the user\'s password on a fake login page',
        'An intercepted authorization code being redeemed by someone other than the client that started the flow',
        'Access tokens being replayed at a different API',
        'Expired ID tokens being accepted',
      ],
      answer: 1,
      explanation: "The code travels through the browser and can leak. Redeeming it requires the `code_verifier`, which only the original client has; the AS checks `SHA256(verifier)` against the challenge sent at the start. It does not stop phishing, and `aud` checks (not PKCE) stop cross-API replay.",
    },
    {
      kind: 'predict',
      prompt: "What does this print? (Base64url of a SHA-256 hash, no padding.)",
      code: `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
)

func main() {
	v := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	sum := sha256.Sum256([]byte(v))
	c := base64.RawURLEncoding.EncodeToString(sum[:])
	fmt.Println(len(sum), len(c))
	fmt.Println(c == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
}`,
      answer: `32 43
true`,
      explanation: "SHA-256 produces 32 bytes; unpadded base64 encodes them as ceil(32 × 8 / 6) = 43 characters. The value matches the S256 example in RFC 7636 Appendix B.",
    },
    {
      kind: 'mcq',
      prompt: "An ID token arrives with `aud: [\"admin-app\"]`. Your app's client ID is `shop-web`. The signature and expiry are valid. What should you do?",
      options: [
        'Accept it: the issuer signed it',
        'Accept it if the email is verified',
        'Reject it: it was issued to a different client',
        'Exchange it for an access token first',
      ],
      answer: 2,
      explanation: "The audience must contain your client ID (OIDC Core §3.1.3.7). Otherwise any token issued to any app by the same provider would log users into yours.",
    },
    {
      kind: 'mcq',
      prompt: "A backend job syncs invoices every night between two of your services. No user is involved. Which grant fits?",
      options: ['Authorization code + PKCE', 'Implicit', 'Client credentials', 'Resource owner password credentials'],
      answer: 2,
      explanation: "Client credentials: the job authenticates as itself (secret, private-key JWT or mTLS) and gets a token for its own permissions. The code flow needs a user at a browser; implicit and password grants are deprecated.",
    },
    {
      kind: 'findbug',
      prompt: "This callback handler logs users in. Which line is the security bug?",
      code: `func (a *App) callback(w http.ResponseWriter, r *http.Request) {
	sess := a.preLogin(r)
	if r.URL.Query().Get("state") != sess.State {
		http.Error(w, "bad state", http.StatusBadRequest)
		return
	}
	tok, err := a.oauth.Exchange(r.Context(), r.URL.Query().Get("code"), oauth2.VerifierOption(sess.Verifier))
	if err != nil {
		http.Error(w, "exchange failed", http.StatusBadGateway)
		return
	}
	idt, err := a.verifier.Verify(r.Context(), tok.Extra("id_token").(string))
	if err != nil {
		http.Error(w, "bad id token", http.StatusUnauthorized)
		return
	}
	var c struct{ Sub, Nonce string }
	idt.Claims(&c)
	a.startSession(w, idt.Issuer, c.Sub)
}`,
      bugLines: [19],
      explanation: "The `nonce` claim is decoded but never compared with `sess.Nonce` before starting the session, so a replayed ID token from another login would be accepted. Check `c.Nonce == sess.Nonce` (and fail closed) before line 19. (The `go-oidc` verifier checks signature, issuer, audience and expiry, but the nonce comparison is the app's job.)",
    },
  ],
  exercises: [
    {
      id: 'b7-oauth-ex1',
      title: 'Validate ID token claims',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Validate(c, want, now)` for an ID token whose signature has already been verified. Apply the seven checks in the doc comment **in order** and return the first failure's sentinel error, or `nil`.",
        "Leeway applies to time checks only: the token is still valid while `now < exp + leeway`, and `nbf` is satisfied once `now >= nbf - leeway`. A missing `exp` (0) is an error; a missing `nbf` is fine. Issuer comparison is exact: `https://auth.example.com/` is not `https://auth.example.com`.",
      ),
      starter: idStarter,
      solution: idSolution,
      hints: [
        "A `switch { case ...: return ErrX }` with one case per rule keeps the order obvious.",
        "Turn claims into times with `time.Unix(c.Exp, 0)` and compare with `now.Before(...)`.",
        "The azp rule: `(len(c.Aud) > 1 || c.Azp != \"\") && c.Azp != want.ClientID`.",
      ],
      check: { type: 'test', testCode: idTest },
      expectedOutputDescription: "`go test` passes: exact issuer, subject, audience and azp rules, expiry and not-before with leeway, and nonce.",
    },
    {
      id: 'b7-oauth-ex2',
      title: 'PKCE: verifier, challenge and check',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the three PKCE functions an authorization server needs:",
        "- `ValidVerifier(v)`: 43 to 128 characters, each from `A-Z a-z 0-9 - . _ ~` (RFC 7636 §4.1).\n- `Challenge(v)`: `BASE64URL(SHA256(v))` without padding (`base64.RawURLEncoding`).\n- `Check(verifier, stored)`: the verifier is valid **and** its challenge equals the stored one, compared with `subtle.ConstantTimeCompare`.",
        "The tests use the RFC 7636 Appendix B test vector.",
      ),
      starter: pkceStarter,
      solution: pkceSolution,
      hints: [
        "Loop over bytes (`v[i]`), not runes: any non-ASCII byte is invalid anyway.",
        "`sha256.Sum256` returns a `[32]byte`; slice it with `sum[:]` before encoding.",
        "`subtle.ConstantTimeCompare` returns 1 when equal.",
      ],
      check: { type: 'test', testCode: pkceTest },
      expectedOutputDescription: "`go test` passes: the RFC test vector, length and character rules, and constant-time checking.",
    },
  ],
  realWorld: md(
    "- **IETF**: RFC 9700 (January 2025) is the current OAuth 2.0 security best practice: PKCE for public clients and recommended for all, exact redirect URI matching, no implicit grant, no password grant, sender-constrained or rotated refresh tokens. The OAuth 2.1 Internet-Draft folds these into a single document but is not yet an RFC.\n- **OpenID Foundation**: OpenID Connect Core 1.0 defines the ID token and its validation rules; providers publish discovery documents at `/.well-known/openid-configuration` and keys at their `jwks_uri`.\n- \"Sign in with Google\", Microsoft Entra ID, Okta, Auth0 and Keycloak all implement the OIDC authorization-code flow with PKCE; their documentation recommends it for web, single-page and native apps.",
  ),
  goConnection: {
    lessons: ['l5-authn-basics', 'l5-jwt', 'l5-sessions', 'l3-http-client-production', 'l7-security-crypto'],
    note: md(
      "In Go, the client side of OAuth is `golang.org/x/oauth2` (`Config.AuthCodeURL`, `Config.Exchange`, `GenerateVerifier`, `S256ChallengeOption`, `VerifierOption`), shown statically here because `golang.org/x` modules are not available in the sandbox. ID token verification typically uses `github.com/coreos/go-oidc`. The primitives in this lesson are all stdlib: `crypto/sha256`, `encoding/base64.RawURLEncoding`, `crypto/subtle`, `net/url` for building and parsing redirect URLs, and `crypto/rand.Text` for `state` and `nonce`.",
    ),
  },
  summary: [
    'OAuth 2.0 delegates scoped API access to a client; it is authorization, not authentication.',
    'OpenID Connect adds the ID token, a JWT addressed to the client that says who logged in.',
    'Use the authorization-code flow with PKCE (S256), state and nonce, and exact redirect URIs; implicit and password grants are deprecated.',
    'Validate ID tokens: signature, exact iss, aud contains your client ID (azp when several), exp, nonce; identify users by (iss, sub).',
    'Use client credentials for service-to-service calls, and keep tokens server-side for browser apps where possible.',
  ],
  furtherReading: [
    { title: 'RFC 6749: The OAuth 2.0 Authorization Framework', url: 'https://www.rfc-editor.org/rfc/rfc6749', kind: 'spec' },
    { title: 'RFC 7636: Proof Key for Code Exchange (PKCE)', url: 'https://www.rfc-editor.org/rfc/rfc7636', kind: 'spec' },
    { title: 'RFC 9700: Best Current Practice for OAuth 2.0 Security', url: 'https://www.rfc-editor.org/rfc/rfc9700', kind: 'spec' },
    { title: 'OpenID Connect Core 1.0', url: 'https://openid.net/specs/openid-connect-core-1_0.html', kind: 'spec' },
    { title: 'RFC 9068: JWT Profile for OAuth 2.0 Access Tokens', url: 'https://www.rfc-editor.org/rfc/rfc9068', kind: 'spec' },
    { title: 'RFC 7662: OAuth 2.0 Token Introspection', url: 'https://www.rfc-editor.org/rfc/rfc7662', kind: 'spec' },
    { title: 'The OAuth 2.1 Authorization Framework (IETF Internet-Draft)', url: 'https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/', kind: 'spec', note: 'Work in progress, not yet an RFC.' },
  ],
  glossary: ['sd-oauth2', 'sd-pkce', 'sd-oidc', 'sd-jwt', 'sd-id-token', 'sd-refresh-token-rotation'],
  thinking: {
    model:
      'OAuth is a **delegation receipt**: it lets an app act for a user on one API, within a scope, without ever seeing the password. It never says who the user is. Every OAuth bug is a confusion about **which party a token is addressed to** and **which party could have injected a message** on the redirect.',
    questions: [
      'Do I need to call an API on the user\'s behalf (OAuth), to know who logged in (OIDC), or both?',
      'Which messages travel through the browser, where an attacker can see or forge them, and which go back-channel?',
      'Who is the audience of this token: my app (ID token) or a resource server (access token)?',
      'What ties this callback to the login attempt this browser started (state, nonce, PKCE verifier)?',
      'What is the stable identity key for this user, and could a different issuer produce the same value?',
    ],
    approach: [
      'Draw the four roles and label each arrow front-channel (browser redirect) or back-channel (server to server).',
      'Use the authorization-code flow with PKCE (S256) for every user-facing client; client credentials for service-to-service.',
      'On the callback, check state before anything else, then exchange the code back-channel with the verifier and an exact redirect URI.',
      'Validate the ID token: signature with the issuer\'s keys, exact iss, aud contains your client ID, exp, and the nonce you sent.',
      'Key the local account on (iss, sub), request the narrowest scopes, and keep tokens on the server where you can.',
    ],
    rulesOfThumb: [
      'If a value came back through the browser, assume an attacker could have chosen it until a check proves otherwise.',
      'An access token is opaque to the client by contract; reading it to log a user in is a bug even when it happens to be a JWT.',
      'Implicit and password grants are legacy; any new design that needs them is solving the wrong problem.',
      'Email is a contact detail, not an identity: it can change, be reused, or be unverified at some providers.',
    ],
    misconceptions: [
      {
        myth: 'OAuth is a login protocol.',
        reality: 'OAuth delegates API access. Login is OpenID Connect, which adds an ID token addressed to the client.',
      },
      {
        myth: 'PKCE is only for mobile apps without a client secret.',
        reality: 'Current guidance applies PKCE to every client, including confidential web apps, because it also stops authorization-code injection.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'follow-one-request'],
  },
}
