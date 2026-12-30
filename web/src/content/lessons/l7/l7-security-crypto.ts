import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-security-crypto',
  moduleId: 'l7-m21-security',
  title: 'Using cryptography correctly',
  minutes: 14,
  glossary: ['hmac', 'constant-time-compare', 'sd-password-hashing', 'sd-tls', 'sd-envelope-encryption'],
  objectives: [
    'Generate tokens and keys with crypto/rand, never math/rand',
    'Compare secrets in constant time with crypto/subtle and hmac.Equal',
    'Authenticate data with HMAC, and store API keys and passwords as hashes of the right kind',
    'Configure TLS by leaving Go\'s safe defaults alone, and recognize settings that break it',
  ],
  skills: ['security'],
  intro: md(
    "Go's standard library has an unusually complete and carefully reviewed cryptography stack: `crypto/rand`, `crypto/subtle`, `crypto/hmac`, `crypto/sha256`, `crypto/tls`, and since Go 1.24 `crypto/pbkdf2`, `crypto/hkdf`, `crypto/sha3` and `crypto/mlkem`. Its design goal is that the obvious way to use each package is the secure way.",
    "So most cryptographic bugs in Go services aren't broken algorithms. They're **misuse**: random tokens from `math/rand`, secrets compared with `==`, passwords hashed with plain SHA-256, `InsecureSkipVerify: true` copied from a forum answer. This lesson is about using the primitives correctly and leaving the hard parts to the library: **don't roll your own**.",
  ),
  analogy: md(
    "A safe deposit box. `crypto/rand` cuts keys nobody can guess. A constant-time comparison is a lock that takes the same time to reject every wrong key, so a burglar can't tell which pins were right by listening. An HMAC is a wax seal stamped with a signet ring only you hold: anyone can read the letter, but nobody can change it without breaking the seal. TLS is the armoured van; it works as designed only if you don't prop the doors open (`InsecureSkipVerify`).",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'tls-handshake' } },
    caption: md(
      "A conceptual model of the TLS 1.3 handshake. The client and server agree on keys with an ephemeral key exchange, and the client verifies the server's certificate chain against trusted roots. `crypto/tls` does all of this by default; the most dangerous TLS bug in Go code is turning that certificate verification off.",
    ),
  },
  internals: md(
    "### Randomness",
    "`math/rand` and `math/rand/v2` are fast, predictable generators for simulations and jitter; their output must never be used as a secret. `crypto/rand` reads from the operating system's cryptographically secure generator. Since Go 1.24, `rand.Read` never returns an error (it crashes the program irrecoverably if the OS fails, which on supported systems doesn't happen), and `rand.Text()` returns a base32 string with at least 128 bits of randomness, ideal for tokens and generated passwords.",
    "### Constant-time comparison",
    "`bytes.Equal` and `==` return as soon as a byte differs. By timing many requests, an attacker can learn how many leading bytes of a guessed secret were right and recover it byte by byte. `subtle.ConstantTimeCompare(a, b)` takes time that depends only on the length, and returns 1 for equal, 0 otherwise (immediately 0 if the lengths differ, so lengths aren't secret). `hmac.Equal` does the same for MACs.",
    "### HMAC vs plain hashes",
    "A hash (SHA-256) detects accidental change but anyone can recompute it. An **HMAC** mixes in a secret key, so only key holders can produce a valid tag: use it for signed cookies, webhook signatures and tamper-proof tokens. It authenticates; it doesn't encrypt. For confidentiality, use an AEAD such as AES-GCM (`crypto/cipher`) with a unique nonce per message, or better, a higher-level library or TLS.",
    "### Storing credentials",
    "- **Passwords** are low-entropy, so store them with a deliberately slow, salted password hash: bcrypt (`golang.org/x/crypto/bcrypt`) or argon2id (`golang.org/x/crypto/argon2`); `crypto/pbkdf2` (Go 1.24) is the stdlib option where FIPS compliance requires it. Plain SHA-256 is far too fast: GPUs try billions of guesses per second.\n- **Random API keys** (like those from `rand.Text()`) have 128 bits of entropy, so a fast SHA-256 of the key is enough to store: brute force is hopeless anyway, and lookups stay cheap.",
    "### TLS",
    "`crypto/tls` defaults are safe: TLS 1.2 minimum, TLS 1.3 preferred, modern cipher suites (TLS 1.3 suites aren't even configurable), certificate verification on, and post-quantum hybrid key exchange enabled by default in recent releases. Good TLS configuration in Go mostly means **not** setting `InsecureSkipVerify`, not lowering `MinVersion`, and not hand-picking `CipherSuites` from an old blog post.",
  ),
  deepDive: md(
    "### Webhook signature verification",
    fence(`func verifyWebhook(secret []byte, body []byte, header string) bool {
	got, err := hex.DecodeString(strings.TrimPrefix(header, "sha256="))
	if err != nil {
		return false
	}
	m := hmac.New(sha256.New, secret)
	m.Write(body)
	return hmac.Equal(got, m.Sum(nil))
}`),
    "Read the body with a size limit, verify the signature on the raw bytes **before** parsing JSON, and also check a timestamp if the provider sends one, to stop replays.",
    "### Password hashing with bcrypt",
    fence(`import "golang.org/x/crypto/bcrypt"

hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
// store hash (it includes salt and cost)

err = bcrypt.CompareHashAndPassword(hash, []byte(attempt))
// err == nil means the password matches`),
    "### TLS for a client that talks to an internal CA",
    fence(`pool := x509.NewCertPool()
if !pool.AppendCertsFromPEM(internalCAPEM) {
	return errors.New("no CA certs parsed")
}
client := &http.Client{
	Transport: &http.Transport{
		TLSClientConfig: &tls.Config{RootCAs: pool}, // not InsecureSkipVerify
	},
	Timeout: 10 * time.Second,
}`),
    "Adding your CA to `RootCAs` keeps full verification, including host-name checks. For mutual TLS, set `Certificates` on the client and `ClientAuth: tls.RequireAndVerifyClientCert` with `ClientCAs` on the server.",
    "### FIPS 140-3",
    "Go 1.24 introduced a native FIPS 140-3 mode (`GODEBUG=fips140=on`, or `GOFIPS140` at build time) that restricts the standard library to approved algorithms. If you need compliance, use it instead of swapping in cgo-based crypto.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
)

// newAPIKey returns a key to show the user once, and the hash to store.
func newAPIKey() (key string, stored [32]byte) {
	key = "sk_" + rand.Text() // 128+ bits from the OS CSPRNG
	return key, sha256.Sum256([]byte(key))
}

// checkAPIKey compares hashes in constant time.
func checkAPIKey(presented string, stored [32]byte) bool {
	got := sha256.Sum256([]byte(presented))
	return subtle.ConstantTimeCompare(got[:], stored[:]) == 1
}

// sign returns an HMAC-SHA256 tag for msg under key.
func sign(key []byte, msg string) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(msg))
	return m.Sum(nil)
}

func main() {
	key, stored := newAPIKey()
	fmt.Println("key length:", len(key), "prefix:", key[:3])
	fmt.Println("valid key:", checkAPIKey(key, stored))
	fmt.Println("wrong key:", checkAPIKey(key+"x", stored))

	// Deterministic HMAC with a fixed demo key (real keys come from a secret store).
	secret := []byte("demo-secret-do-not-use")
	tag := sign(secret, "user=42")
	fmt.Println("tag:", hex.EncodeToString(tag)[:16]+"...")
	fmt.Println("verify ok:      ", hmac.Equal(tag, sign(secret, "user=42")))
	fmt.Println("verify tampered:", hmac.Equal(tag, sign(secret, "user=1")))
}`,
    expectedOutput: `key length: 29 prefix: sk_
valid key: true
wrong key: false
tag: 3cede907d16de324...
verify ok:       true
verify tampered: false`,
  },
  walkthrough: [
    { lines: [12, 16], text: "A new API key: a recognizable prefix plus `rand.Text()` (26 base32 characters today, at least 128 bits). The user sees the key once; the server stores only its SHA-256, so a database leak doesn't leak usable keys." },
    { lines: [18, 22], text: "To check a presented key, hash it and compare the hashes with `subtle.ConstantTimeCompare`. Comparing fixed-length hashes also hides the key's length." },
    { lines: [24, 29], text: "`hmac.New(sha256.New, key)` gives a keyed hash. Writing the message and calling `Sum(nil)` produces a 32-byte tag." },
    { lines: [32, 35], text: "The key itself is random, so only its length and prefix are printed; the comparison results are deterministic." },
    { lines: [37, 42], text: "With a fixed demo secret the tag is reproducible. Verification recomputes the tag and compares with `hmac.Equal`; changing the message from `user=42` to `user=1` fails verification." },
  ],
  mistakes: [
    {
      title: 'Generating tokens with math/rand',
      wrong: `import "math/rand/v2"

token := fmt.Sprintf("%016x", rand.Uint64())`,
      right: `import "crypto/rand"

token := rand.Text()`,
      explanation: "`math/rand` generators are not designed to resist prediction; their outputs must not be secrets. Use `crypto/rand` for anything an attacker must not guess: session IDs, reset tokens, API keys, nonces.",
    },
    {
      title: 'Comparing secrets with ==',
      wrong: `if r.Header.Get("X-API-Key") == cfg.APIKey {`,
      right: `got := sha256.Sum256([]byte(r.Header.Get("X-API-Key")))
want := sha256.Sum256([]byte(cfg.APIKey))
if subtle.ConstantTimeCompare(got[:], want[:]) == 1 {`,
      explanation: "String comparison stops at the first differing byte, leaking timing information. Over a network the signal is noisy, but attackers can average many requests. Use `subtle.ConstantTimeCompare` (or `hmac.Equal` for MACs).",
    },
    {
      title: 'Hashing passwords with a fast hash',
      wrong: `sum := sha256.Sum256([]byte(password))
store(hex.EncodeToString(sum[:]))`,
      right: `hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)`,
      explanation: "SHA-256 is built to be fast; leaked unsalted password hashes are cracked at billions of guesses per second, and identical passwords produce identical hashes. Password hashes must be salted and slow: bcrypt, argon2id, or PBKDF2 with a high iteration count.",
    },
    {
      title: 'Turning off certificate verification',
      wrong: `tr := &http.Transport{
	TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
}`,
      right: `tr := &http.Transport{
	TLSClientConfig: &tls.Config{RootCAs: internalCAPool},
}`,
      explanation: "With verification off, anyone on the network path can impersonate the server: the connection is encrypted, but to the attacker. It's usually added to get past a self-signed or internal certificate; trust that CA via `RootCAs` instead.",
    },
  ],
  bestPractices: [
    "Use `crypto/rand` (`rand.Text`, `rand.Read`) for every secret value; keep `math/rand` for non-security randomness.",
    "Compare secrets with `subtle.ConstantTimeCompare` and MACs with `hmac.Equal`.",
    "Use HMAC-SHA256 to authenticate data you hand out and get back; verify before parsing.",
    "Store passwords with bcrypt/argon2id (or PBKDF2), random API keys as SHA-256 hashes.",
    "Use `crypto/tls` defaults; add CAs with `RootCAs`, never `InsecureSkipVerify`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"crypto/rand"
	"crypto/subtle"
	"fmt"
)

func main() {
	a, b, c := []byte("s3cret"), []byte("s3cret"), []byte("s3cre")
	fmt.Println(subtle.ConstantTimeCompare(a, b), subtle.ConstantTimeCompare(a, c))
	fmt.Println(len(rand.Text()))
}`,
      answer: `1 0
26`,
      explanation: "`ConstantTimeCompare` returns 1 for equal slices and 0 otherwise; different lengths return 0 straight away. `rand.Text` currently returns 26 base32 characters (26 × 5 = 130 bits ≥ 128); the docs allow longer results in future versions.",
    },
    {
      kind: 'findbug',
      prompt: 'This webhook handler verifies an HMAC signature but leaks timing information. Click the line.',
      code: `func verify(secret, body []byte, sigHex string) bool {
	sig, err := hex.DecodeString(sigHex)
	if err != nil {
		return false
	}
	m := hmac.New(sha256.New, secret)
	m.Write(body)
	return bytes.Equal(sig, m.Sum(nil))
}`,
      bugLines: [8],
      explanation: "`bytes.Equal` returns at the first mismatched byte. Use `hmac.Equal(sig, m.Sum(nil))`, which compares in constant time.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is the right way to store user passwords?',
      options: [
        'SHA-256 of the password',
        'SHA-256 of the password with a per-user salt',
        'A slow, salted password hash such as bcrypt or argon2id',
        'AES-encrypted with a key in the config',
      ],
      answer: 2,
      explanation: "Salting stops precomputed tables, but SHA-256 is still too fast to resist offline guessing. Encryption is reversible, so a stolen key reveals every password.",
    },
    {
      kind: 'mcq',
      prompt: 'A service calls an internal API whose certificate is signed by your company CA, and gets `x509: certificate signed by unknown authority`. What is the right fix?',
      options: [
        'Set `InsecureSkipVerify: true` for that client',
        'Add the company CA certificate to `tls.Config.RootCAs` (or the system trust store in the image)',
        'Lower `MinVersion` to TLS 1.0',
        'Switch the call to plain HTTP inside the cluster',
      ],
      answer: 1,
      explanation: "Trust the CA that signed the certificate. Verification, including the host-name check, stays on.",
    },
  ],
  exercises: [
    {
      id: 'l7-security-crypto-ex1',
      title: 'Signed cookie values',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement tamper-proof cookie values:",
        "- `Sign(key, value)` returns `value + \".\" + tag`, where `tag` is the HMAC-SHA256 of `value` under `key`, encoded with `base64.RawURLEncoding` (URL-safe, no padding).\n- `Verify(key, signed)` splits at the **last** dot (values may contain dots), decodes the tag, recomputes the HMAC and compares with `hmac.Equal`. It returns the value and `true` only if everything checks out.",
        "Go 1.27's `strings.CutLast` splits around the last occurrence of a separator.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// Sign returns value + "." + base64url(HMAC-SHA256(key, value)).
func Sign(key []byte, value string) string {
	// TODO: compute HMAC-SHA256 of value and append "." + base64url (no padding).
	return value + "."
}

// Verify checks a value produced by Sign and returns the original value.
func Verify(key []byte, signed string) (string, bool) {
	// TODO: split at the LAST ".", decode the tag, recompute the HMAC and
	// compare with hmac.Equal (never with == or bytes.Equal).
	value, _, ok := strings.Cut(signed, ".")
	return value, ok
}

func main() {
	key := []byte("demo-secret-do-not-use")
	c := Sign(key, "user=42")
	fmt.Println(c)
	fmt.Println(Verify(key, c))
	fmt.Println(Verify(key, strings.Replace(c, "42", "1", 1)))
}`,
      solution: `package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strings"
)

// Sign returns value + "." + base64url(HMAC-SHA256(key, value)).
func Sign(key []byte, value string) string {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(value))
	return value + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// Verify checks a value produced by Sign and returns the original value.
func Verify(key []byte, signed string) (string, bool) {
	value, tag, ok := strings.CutLast(signed, ".")
	if !ok {
		return "", false
	}
	got, err := base64.RawURLEncoding.DecodeString(tag)
	if err != nil {
		return "", false
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte(value))
	if !hmac.Equal(got, m.Sum(nil)) {
		return "", false
	}
	return value, true
}

func main() {
	key := []byte("demo-secret-do-not-use")
	c := Sign(key, "user=42")
	fmt.Println(c)
	fmt.Println(Verify(key, c))
	fmt.Println(Verify(key, strings.Replace(c, "42", "1", 1)))
}`,
      hints: [
        "`m := hmac.New(sha256.New, key); m.Write([]byte(value)); tag := m.Sum(nil)`.",
        "`value, tag, ok := strings.CutLast(signed, \".\")` (Go 1.27); `strings.LastIndexByte` works on older versions.",
        "Return false if the tag doesn't decode, and compare with `hmac.Equal`, which also handles different lengths safely.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
)

var key = []byte("test-key-0123456789")

func TestRoundTrip(t *testing.T) {
	for _, v := range []string{"user=42", "a.b.c", "", "émoji ✓"} {
		s := Sign(key, v)
		if !strings.HasPrefix(s, v+".") {
			t.Errorf("Sign(%q) = %q, want it to start with the value and a dot", v, s)
		}
		got, ok := Verify(key, s)
		if !ok || got != v {
			t.Errorf("Verify(Sign(%q)) = %q, %v; want %q, true", v, got, ok, v)
		}
	}
}

func TestKnownTag(t *testing.T) {
	want := "user=42.r1zjw_ZRgIeWnNCqfeje-1u_x-qewkGFpIaFs28EEjQ"
	if got := Sign(key, "user=42"); got != want {
		t.Fatalf("Sign = %q, want %q (HMAC-SHA256, unpadded base64url)", got, want)
	}
}

func TestRejects(t *testing.T) {
	good := Sign(key, "user=42") // tag starts with 'r'
	bad := []string{
		strings.Replace(good, "42", "1", 1),  // changed value
		strings.Replace(good, ".r", ".s", 1), // changed tag
		"user=42",                            // no tag
		"user=42.!!!",                        // tag not base64
		"user=42.",                           // empty tag
		Sign([]byte("other key"), "user=42"),
	}
	for _, s := range bad {
		if v, ok := Verify(key, s); ok {
			t.Errorf("Verify(%q) = %q, true; want false", s, v)
		}
	}
}` },
      expectedOutputDescription: '`TestRoundTrip`, `TestKnownTag` and `TestRejects` pass.',
    },
  ],
  summary: [
    'Use crypto/rand for every secret; rand.Text gives a 128-bit token string, and rand.Read never fails since Go 1.24.',
    'Compare secrets in constant time with subtle.ConstantTimeCompare or hmac.Equal.',
    'HMAC authenticates data with a secret key; a plain hash does not.',
    'Passwords need slow salted hashes (bcrypt, argon2id, PBKDF2); random API keys can be stored as SHA-256.',
    'crypto/tls defaults are safe; trust private CAs via RootCAs instead of disabling verification.',
  ],
  furtherReading: [
    { title: 'Package crypto/rand', url: 'https://pkg.go.dev/crypto/rand', kind: 'package' },
    { title: 'Package crypto/subtle', url: 'https://pkg.go.dev/crypto/subtle', kind: 'package' },
    { title: 'Package crypto/hmac', url: 'https://pkg.go.dev/crypto/hmac', kind: 'package' },
    { title: 'Go blog: Go Cryptography Security Audit', url: 'https://go.dev/blog/tob-crypto-audit', kind: 'blog' },
    { title: 'Go FIPS 140-3 Compliance', url: 'https://go.dev/doc/security/fips140', kind: 'official' },
  ],
  thinking: {
    model:
      'In application code, cryptography fails at the seams, not in the maths. Assume the algorithms are sound and audit the places your code touches them: where randomness comes from, how secrets are compared, which kind of hash protects which kind of secret, and which TLS setting someone changed.',
    questions: [
      'Does every token, key and nonce come from `crypto/rand`?',
      'Are secrets and MACs compared in constant time?',
      'Does this data need integrity under a key (HMAC), or only a fingerprint (a plain hash)?',
      'Is this credential low-entropy (a password, needs a slow hash) or high-entropy random (an API key, a fast hash is fine)?',
      'Has anything in `tls.Config` been changed from the defaults, and why?',
    ],
    approach: [
      'Grep for `math/rand`, `==` on secrets, MD5 or SHA-1 used for security, and `InsecureSkipVerify`.',
      'Generate tokens with `crypto/rand` (`rand.Text` for strings).',
      'Compare every secret with `hmac.Equal` or `subtle.ConstantTimeCompare`.',
      'Store passwords with bcrypt, argon2id or PBKDF2, and random API keys as SHA-256.',
      'Leave `tls.Config` at its defaults, and trust internal CAs through `RootCAs`.',
    ],
    rulesOfThumb: [
      'If you are choosing a cipher mode or padding by hand, stop and look for a higher-level API.',
      'Verifying an HMAC webhook signature means comparing two MACs, so the comparison must be constant time.',
      'Never ship `InsecureSkipVerify` outside a test; fix the trust store instead.',
    ],
    misconceptions: [
      {
        myth: 'SHA-256 is a secure way to store passwords.',
        reality: 'It is fast by design, so leaked hashes can be guessed by the billions per second on cheap hardware. Passwords need slow, salted hashes.',
      },
      {
        myth: '`math/rand` is random enough for tokens.',
        reality: 'Its generators are not designed to resist prediction; someone who sees enough output can predict what comes next. Secrets need a cryptographic source.',
      },
    ],
    models: ['think-like-an-attacker'],
  },
}
