import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

const ctCode = `package main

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
	fmt.Println(equal([]byte{7, 2, 9}, []byte{7, 5, 9}))
}`

const a = { name: 'a', type: '[]byte', value: '[7 2 9]' }
const b = { name: 'b', type: '[]byte', value: '[7 5 9]' }

export const lesson: Lesson = {
  id: 'l5-password-hashing',
  moduleId: 'l5-m12-password-hashing',
  title: 'Hashing passwords correctly',
  minutes: 12,
  glossary: ['sd-password-hashing', 'constant-time-compare'],
  objectives: [
    'Explain why passwords need a slow, salted hash rather than SHA-256',
    'Use bcrypt and argon2id from golang.org/x/crypto, and PBKDF2 from the standard library',
    'Store algorithm, parameters and salt with the hash so parameters can change later',
    'Compare secrets in constant time and avoid user enumeration at login',
    'Rehash on login when the stored parameters are out of date',
  ],
  skills: ['backend', 'security'],
  intro: md(
    "When a database leaks (and you should plan as if it will), attackers try billions of guesses per second against the stored password hashes. A general-purpose hash such as SHA-256 is designed to be **fast**, which is exactly wrong here: a single GPU computes billions of SHA-256 hashes per second.",
    "Password hashing functions are deliberately **slow** and **salted**. Slowness (a tunable *cost*) makes each guess expensive. A random per-user *salt* makes identical passwords produce different hashes, so attackers can't use precomputed tables or crack every user with the same password at once.",
    "The usual choices are **argon2id** (memory-hard, the current OWASP first choice), **bcrypt** (decades of use, still fine) and **PBKDF2** (widely approved, e.g. for FIPS). bcrypt and argon2 live in `golang.org/x/crypto`; PBKDF2 has been in the standard library as `crypto/pbkdf2` since Go 1.24, which is why this lesson's runnable code uses it.",
  ),
  analogy: md(
    "A fast hash is a padlock that opens in a millisecond: a thief with the lock in hand tries every combination by lunch. A password hash is a time-lock safe that takes half a second per attempt. A legitimate user tries once and never notices; a thief trying a billion combinations needs centuries. The salt gives every customer a different model of safe, so cracking one teaches the thief nothing about the next.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Constant-time comparison: no early exit',
        code: ctCode,
        steps: [
          { line: 17, note: '`main` calls `equal` with two 3-byte slices that differ only in the middle byte.', frames: [{ func: 'main', vars: [] }] },
          { line: 6, note: 'Lengths are equal (3 and 3). Length is not secret for fixed-size hashes, so returning early here is fine.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b] }] },
          { line: 9, note: '`v` will accumulate every difference. It starts at zero.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b, { name: 'v', type: 'byte', value: '0', changed: true }] }] },
          { line: 11, note: 'i = 0: `7 ^ 7 = 0`, so `v |= 0` leaves `v` at 0.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b, { name: 'v', type: 'byte', value: '0' }, { name: 'i', type: 'int', value: '0', changed: true }] }] },
          { line: 11, note: 'i = 1: `2 ^ 5 = 7`. The bytes differ, `v` becomes 7. A naive `bytes.Equal`-style loop would **return here**, after fewer steps than for a match.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b, { name: 'v', type: 'byte', value: '7', changed: true }, { name: 'i', type: 'int', value: '1', changed: true }] }] },
          { line: 11, note: 'i = 2: `9 ^ 9 = 0`; `v` stays 7. The loop still visits every byte, so the running time does not reveal **where** the first difference is.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b, { name: 'v', type: 'byte', value: '7' }, { name: 'i', type: 'int', value: '2', changed: true }] }] },
          { line: 13, note: '`v == 0` is false: at least one byte differed.', frames: [{ func: 'main', vars: [] }, { func: 'equal', vars: [a, b, { name: 'v', type: 'byte', value: '7' }] }] },
          { line: 17, note: '`main` prints `false`.', frames: [{ func: 'main', vars: [] }], output: 'false\n' },
        ],
      },
    },
    caption: md(
      "This is the idea behind `crypto/subtle.ConstantTimeCompare`, written out in plain Go. The real function is implemented carefully so the compiler cannot add an early exit; always use it (or `hmac.Equal`) rather than your own loop. Comparing with `==` or `bytes.Equal` can stop at the first differing byte, and an attacker who measures response times can recover a secret token byte by byte.",
    ),
  },
  internals: md(
    "### What gets stored",
    "Store one string per user that records the **algorithm, its parameters, the salt and the hash**. Then you can raise the cost later without breaking old logins. bcrypt and argon2 use well-known formats:",
    fence(`$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy     bcrypt, cost 10
$argon2id$v=19$m=65536,t=3,p=4$<salt b64>$<hash b64>           argon2id (PHC string format)
pbkdf2-sha256$600000$<salt b64>$<key b64>                      this lesson's PBKDF2 format`, 'text'),
    "### bcrypt (golang.org/x/crypto/bcrypt)",
    fence(`hash, err := bcrypt.GenerateFromPassword([]byte(password), 12) // cost 12; DefaultCost is 10
// store string(hash)

err = bcrypt.CompareHashAndPassword(hash, []byte(attempt))
if errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
	// wrong password
}`),
    "bcrypt generates the salt for you and embeds it, with the cost, in the 60-byte output. Each +1 in cost doubles the work. bcrypt only uses the **first 72 bytes** of the password; current `x/crypto/bcrypt` returns `bcrypt.ErrPasswordTooLong` from `GenerateFromPassword` instead of silently truncating, so cap password length (or pre-hash carefully) and handle that error.",
    "### argon2id (golang.org/x/crypto/argon2)",
    fence(`salt := make([]byte, 16)
rand.Read(salt)
key := argon2.IDKey([]byte(password), salt, 2, 19*1024, 1, 32) // time=2, memory=19 MiB (in KiB), threads=1
// encode as $argon2id$v=19$m=19456,t=2,p=1$<salt>$<key>; x/crypto/argon2 has no encoder`),
    "argon2id is **memory-hard**: each guess needs megabytes of RAM, which blunts GPU and ASIC attacks. The package only derives keys, so you write the encode and parse code yourself (as this lesson's example does for PBKDF2) or use a small wrapper library.",
    "### PBKDF2 (crypto/pbkdf2, standard library since Go 1.24)",
    "`pbkdf2.Key(sha256.New, password, salt, iter, keyLen)` iterates HMAC-SHA256. It is not memory-hard, so it needs many iterations: OWASP currently suggests 600,000 for PBKDF2-HMAC-SHA256. Choose it when you need a FIPS 140-approved algorithm or want to avoid dependencies.",
    "### Choosing a cost",
    "Tune so one hash takes roughly a few hundred milliseconds on your production hardware, and remember login throughput: at 250 ms per hash, one core verifies about four logins per second. Rate-limit login endpoints so attackers can't use your CPU against you.",
  ),
  deepDive: md(
    "### Timing-safe login and user enumeration",
    "If `login` returns immediately for an unknown email but takes 250 ms to check a password for a known one, response times reveal which emails have accounts. Run a hash comparison either way:",
    fence(`u, err := users.ByEmail(ctx, email)
if errors.Is(err, ErrNotFound) {
	bcrypt.CompareHashAndPassword(dummyHash, []byte(password)) // same cost, result ignored
	return ErrInvalidCredentials
}
if err != nil {
	return err
}
if bcrypt.CompareHashAndPassword(u.PasswordHash, []byte(password)) != nil {
	return ErrInvalidCredentials
}`),
    "Return the **same** error and message for \"no such user\" and \"wrong password\".",
    "### Rehash on login",
    "Login is the only moment you have the plaintext. If the stored hash uses an old algorithm or a lower cost than today's setting (`bcrypt.Cost(hash)` reads it back), compute a new hash after a **successful** check and save it. Over time active users migrate to the new parameters automatically.",
    "### Peppers",
    "A *pepper* is a secret key, kept outside the database (in a secrets manager), mixed in with HMAC before or after hashing. It helps only if the database leaks without the application secrets. Treat it as an optional extra, not a substitute for a proper password hash.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const iterations = 600_000 // OWASP's recommendation for PBKDF2-HMAC-SHA256

var b64 = base64.RawStdEncoding

// hashPassword returns "pbkdf2-sha256$<iterations>$<salt>$<key>".
func hashPassword(password string, iter int) (string, error) {
	salt := make([]byte, 16)
	rand.Read(salt) // never returns an error since Go 1.24
	key, err := pbkdf2.Key(sha256.New, password, salt, iter, 32)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", iter, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

// verifyPassword re-derives the key with the stored salt and iterations.
func verifyPassword(encoded, password string) (ok, rehash bool, err error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false, false, errors.New("unknown hash format")
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil {
		return false, false, err
	}
	salt, err := b64.DecodeString(parts[2])
	if err != nil {
		return false, false, err
	}
	want, err := b64.DecodeString(parts[3])
	if err != nil {
		return false, false, err
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, iter, len(want))
	if err != nil {
		return false, false, err
	}
	ok = subtle.ConstantTimeCompare(got, want) == 1
	return ok, ok && iter < iterations, nil
}

func main() {
	h1, _ := hashPassword("correct horse", iterations)
	h2, _ := hashPassword("correct horse", iterations)
	fmt.Println(strings.Join(strings.Split(h1, "$")[:2], "$"), len(h1))
	fmt.Println("same password, same hash?", h1 == h2)

	fmt.Println(verifyPassword(h1, "correct horse"))
	fmt.Println(verifyPassword(h1, "Correct horse"))

	old, _ := hashPassword("correct horse", 10_000) // stored years ago
	fmt.Println(verifyPassword(old, "correct horse"))
}`,
    expectedOutput: `pbkdf2-sha256$600000 87
same password, same hash? false
true false <nil>
false false <nil>
true true <nil>`,
  },
  walkthrough: [
    { lines: [15, 17], text: "The current work factor lives in one constant. Raising it later is safe because every stored hash records the iteration count it was made with." },
    { lines: [19, 28], text: "A fresh 16-byte random salt per password, then 600,000 rounds of HMAC-SHA256 producing a 32-byte key. The algorithm, iteration count, salt and key are encoded together into one string for the `password_hash` column." },
    { lines: [30, 47], text: "Verification parses the stored string. Everything needed to recompute the hash (algorithm, iterations, salt, key length) comes from the stored value, never from today's constants." },
    { lines: [48, 53], text: "Re-derive and compare with `subtle.ConstantTimeCompare`, which returns 1 for equal slices without exiting early. The second result says the password matched but was hashed with fewer iterations than today's setting, so the caller should rehash and save it." },
    { lines: [57, 60], text: "Two hashes of the same password differ because the salts differ. The program prints only the stable prefix and the length (87 bytes) because the rest is random on every run." },
    { lines: [62, 63], text: "The right password verifies; changing one letter's case fails. Neither is an error: an error means the stored value itself is malformed." },
    { lines: [65, 66], text: "A hash created with 10,000 iterations still verifies, and `rehash` is `true`: this is the moment to call `hashPassword` again and update the row." },
  ],
  mistakes: [
    {
      title: 'Hashing passwords with a fast hash',
      wrong: `sum := sha256.Sum256([]byte(password))
user.PasswordHash = hex.EncodeToString(sum[:])`,
      right: `hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
if err != nil {
	return err
}
user.PasswordHash = string(hash)`,
      explanation: "SHA-256 (or MD5, or SHA-512) has no salt and no work factor. Identical passwords get identical hashes, and attackers test billions of guesses per second on a GPU. Use bcrypt, argon2id or PBKDF2 with a high iteration count.",
    },
    {
      title: 'Comparing hashes or tokens with ==',
      wrong: `if storedToken == r.Header.Get("X-Token") {
	// ok
}`,
      right: `if subtle.ConstantTimeCompare([]byte(storedToken), []byte(r.Header.Get("X-Token"))) == 1 {
	// ok
}`,
      explanation: "String comparison may stop at the first differing byte, leaking how much of the guess was right through timing. For secrets compared directly (API keys, reset tokens, MACs) use `subtle.ConstantTimeCompare` or `hmac.Equal`. bcrypt's `CompareHashAndPassword` already compares in constant time.",
    },
    {
      title: 'Hashing every password with the same salt',
      wrong: `var salt = []byte("my-app-salt")

key, _ := pbkdf2.Key(sha256.New, password, salt, 600_000, 32)`,
      right: `salt := make([]byte, 16)
rand.Read(salt) // crypto/rand, new for every password
key, _ := pbkdf2.Key(sha256.New, password, salt, 600_000, 32)
// store salt alongside key`,
      explanation: "A shared salt lets an attacker crack all users at once: one guess is tested against every row, and users with the same password share a hash. Salts are not secret, but they must be unique per hash.",
    },
    {
      title: 'Different responses for unknown user and wrong password',
      wrong: `if errors.Is(err, ErrNotFound) {
	http.Error(w, "no account with that email", http.StatusNotFound)
	return
}`,
      right: `if errors.Is(err, ErrNotFound) {
	bcrypt.CompareHashAndPassword(dummyHash, []byte(password))
	http.Error(w, "invalid email or password", http.StatusUnauthorized)
	return
}`,
      explanation: "Distinct messages (or distinct response times) let attackers enumerate registered emails. Use one generic message and spend the same hashing time in both branches.",
    },
  ],
  bestPractices: [
    "Use argon2id or bcrypt from `golang.org/x/crypto`, or `crypto/pbkdf2` when you need FIPS or no dependencies; never a bare SHA-* hash.",
    "Store algorithm, parameters and salt with every hash, and rehash after a successful login when parameters are outdated.",
    "Tune the cost so a hash takes a few hundred milliseconds on production hardware, and rate-limit login endpoints.",
    "Compare secrets with `crypto/subtle.ConstantTimeCompare` or `hmac.Equal`, and give identical responses for unknown users and wrong passwords.",
    "Never log passwords or hashes, and enforce a maximum password length (72 bytes for bcrypt).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why is a unique random salt per password important?',
      options: [
        'It makes each individual hash computation slower',
        'It keeps the password secret even if the hash function is broken',
        'It stops precomputed tables and makes identical passwords hash differently, so each user must be attacked separately',
        'It must be kept secret, like an encryption key',
      ],
      answer: 2,
      explanation: "Salts are stored in plain sight next to the hash. Their job is uniqueness: an attacker can't reuse work across users or use precomputed tables. Slowness comes from the cost factor.",
    },
    {
      kind: 'mcq',
      prompt: 'bcrypt is configured with cost 10. You raise it to 12. What happens to users whose hashes were created at cost 10?',
      options: [
        'Their logins fail until they reset their passwords',
        'Their logins still work, because the cost is stored in each hash; you can rehash them at cost 12 after a successful login',
        'bcrypt silently upgrades the stored hashes',
        'Their logins become four times faster',
      ],
      answer: 1,
      explanation: "The bcrypt string embeds its cost (`$2a$10$...`), so `CompareHashAndPassword` uses the old cost for old hashes. Rehash on the next successful login to migrate.",
    },
    {
      kind: 'findbug',
      prompt: 'This API-key check works, but leaks information. Click the vulnerable line.',
      code: `func apiKeyAuth(next http.Handler, key string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get("X-API-Key")
		if got != key {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [4],
      explanation: "`!=` on strings can return as soon as a byte differs, so response timing can leak the key prefix. Use `subtle.ConstantTimeCompare([]byte(got), []byte(key)) != 1`. (Storing only a hash of API keys is even better.)",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about argon2id in Go is accurate?',
      options: [
        'It is in the standard library as crypto/argon2',
        'golang.org/x/crypto/argon2 provides IDKey, which derives the raw key; encoding the salt and parameters into a string is up to you',
        'It ignores the salt if you pass nil',
        'It is faster than SHA-256, which is why it is recommended',
      ],
      answer: 1,
      explanation: "`argon2.IDKey(password, salt, time, memory, threads, keyLen)` returns bytes only. You encode them (typically in the PHC `$argon2id$v=19$m=...,t=...,p=...$salt$hash` format) yourself or with a wrapper.",
    },
  ],
  exercises: [
    {
      id: 'l5-password-hashing-ex1',
      title: 'Verify a stored PBKDF2 hash',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`hashPassword` stores `pbkdf2-sha256$<iterations>$<salt>$<key>` with salt and key in `base64.RawStdEncoding` (the `b64` variable). Implement `verifyPassword(encoded, password string) (bool, error)`:",
        "- Malformed input (wrong number of parts, a prefix other than `pbkdf2-sha256`, bad iteration count, invalid base64) returns `false` and an error that `errors.Is(err, ErrInvalidFormat)`.\n- Otherwise derive a key with the **stored** iterations and salt, of the **stored** key's length, and compare in constant time.\n- A wrong password is `(false, nil)`, not an error.",
        "You'll need to add imports (`crypto/subtle`, `strconv`, `strings`). The tests use 1,000 iterations to stay fast; production code would use far more.",
      ),
      starter: `package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
)

var (
	b64              = base64.RawStdEncoding
	ErrInvalidFormat = errors.New("invalid hash format")
)

// hashPassword returns "pbkdf2-sha256$<iterations>$<base64 salt>$<base64 key>".
func hashPassword(password string, iter int) (string, error) {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, err := pbkdf2.Key(sha256.New, password, salt, iter, 32)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", iter, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

// verifyPassword reports whether password matches encoded.
// Malformed input returns an error wrapping ErrInvalidFormat.
func verifyPassword(encoded, password string) (bool, error) {
	// TODO: split encoded on "$" and check there are 4 parts starting with "pbkdf2-sha256".
	// TODO: parse the iterations, decode the salt and the key (b64).
	// TODO: derive a key of the same length with pbkdf2.Key and compare it
	// in constant time with subtle.ConstantTimeCompare.
	return false, nil
}

func main() {
	h, _ := hashPassword("hunter2", 1000)
	fmt.Println(verifyPassword(h, "hunter2"))
	fmt.Println(verifyPassword(h, "hunter3"))
	fmt.Println(verifyPassword("md5$abc", "hunter2"))
}`,
      solution: `package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var (
	b64              = base64.RawStdEncoding
	ErrInvalidFormat = errors.New("invalid hash format")
)

// hashPassword returns "pbkdf2-sha256$<iterations>$<base64 salt>$<base64 key>".
func hashPassword(password string, iter int) (string, error) {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, err := pbkdf2.Key(sha256.New, password, salt, iter, 32)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", iter, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

// verifyPassword reports whether password matches encoded.
// Malformed input returns an error wrapping ErrInvalidFormat.
func verifyPassword(encoded, password string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false, ErrInvalidFormat
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil || iter < 1 {
		return false, fmt.Errorf("%w: iterations", ErrInvalidFormat)
	}
	salt, err := b64.DecodeString(parts[2])
	if err != nil {
		return false, fmt.Errorf("%w: salt", ErrInvalidFormat)
	}
	want, err := b64.DecodeString(parts[3])
	if err != nil || len(want) == 0 {
		return false, fmt.Errorf("%w: key", ErrInvalidFormat)
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, iter, len(want))
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

func main() {
	h, _ := hashPassword("hunter2", 1000)
	fmt.Println(verifyPassword(h, "hunter2"))
	fmt.Println(verifyPassword(h, "hunter3"))
	fmt.Println(verifyPassword("md5$abc", "hunter2"))
}`,
      hints: [
        "`parts := strings.Split(encoded, \"$\")`, then check `len(parts) == 4` and `parts[0]`.",
        "`strconv.Atoi(parts[1])` for iterations, and `b64.DecodeString` for the salt and key. Wrap failures: `fmt.Errorf(\"%w: salt\", ErrInvalidFormat)`.",
        "`pbkdf2.Key(sha256.New, password, salt, iter, len(want))`, then `subtle.ConstantTimeCompare(got, want) == 1`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"errors"
	"strings"
	"testing"
)

func TestVerifyRoundTrip(t *testing.T) {
	h, err := hashPassword("hunter2", 1000)
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := verifyPassword(h, "hunter2"); !ok || err != nil {
		t.Fatalf("correct password: got (%v, %v), want (true, nil)", ok, err)
	}
	if ok, err := verifyPassword(h, "hunter3"); ok || err != nil {
		t.Fatalf("wrong password: got (%v, %v), want (false, nil)", ok, err)
	}
}

func TestVerifyUsesStoredParameters(t *testing.T) {
	// A hash made elsewhere with a fixed salt, 1234 iterations and a 20-byte key.
	salt := []byte("0123456789abcdef")
	key, _ := pbkdf2.Key(sha256.New, "s3cret", salt, 1234, 20)
	enc := "pbkdf2-sha256$1234$" + b64.EncodeToString(salt) + "$" + b64.EncodeToString(key)
	if ok, err := verifyPassword(enc, "s3cret"); !ok || err != nil {
		t.Fatalf("got (%v, %v), want (true, nil): use the stored iterations, salt and key length", ok, err)
	}
	if ok, _ := verifyPassword(enc, "s3cre"); ok {
		t.Fatal("prefix of the password must not match")
	}
}

func TestVerifyRejectsMalformed(t *testing.T) {
	good, _ := hashPassword("x", 1000)
	p := strings.Split(good, "$")
	bad := []string{
		"",
		"md5$abc",
		"bcrypt$1000$" + p[2] + "$" + p[3],
		"pbkdf2-sha256$many$" + p[2] + "$" + p[3],
		"pbkdf2-sha256$1000$!!!$" + p[3],
		"pbkdf2-sha256$1000$" + p[2] + "$!!!",
	}
	for _, enc := range bad {
		ok, err := verifyPassword(enc, "x")
		if ok || !errors.Is(err, ErrInvalidFormat) {
			t.Errorf("verifyPassword(%q) = (%v, %v), want (false, ErrInvalidFormat)", enc, ok, err)
		}
	}
}` },
      expectedOutputDescription: 'All three tests pass: round trip, stored parameters honored, malformed input rejected.',
    },
  ],
  summary: [
    'Passwords need slow, salted hashes: argon2id, bcrypt, or PBKDF2 with many iterations; never plain SHA-256.',
    'bcrypt and argon2 are in golang.org/x/crypto; crypto/pbkdf2 is in the standard library since Go 1.24.',
    'Store algorithm, parameters and salt with each hash, and rehash on successful login when they are outdated.',
    'Compare secrets in constant time with crypto/subtle, and respond identically for unknown users and wrong passwords.',
    'bcrypt uses at most 72 bytes of the password; cap password length.',
  ],
  furtherReading: [
    { title: 'OWASP Password Storage Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html', kind: 'official' },
    { title: 'Package golang.org/x/crypto/bcrypt', url: 'https://pkg.go.dev/golang.org/x/crypto/bcrypt', kind: 'package' },
    { title: 'Package golang.org/x/crypto/argon2', url: 'https://pkg.go.dev/golang.org/x/crypto/argon2', kind: 'package' },
    { title: 'Package crypto/pbkdf2', url: 'https://pkg.go.dev/crypto/pbkdf2', kind: 'package' },
    { title: 'Package crypto/subtle', url: 'https://pkg.go.dev/crypto/subtle', kind: 'package' },
  ],
  thinking: {
    model:
      'Assume the password table will leak. The hash is not there to stop you from reading passwords; it is there to make each guess so expensive that an attacker with the leaked table and fast hardware gets through only a few weak passwords before they give up.',
    questions: [
      'How long does one hash take on my server, and how many guesses per second would that allow an attacker?',
      'Is each password salted with its own random salt?',
      'Are the algorithm and parameters stored with the hash so I can raise them later?',
      'Does the login path behave the same for unknown users and wrong passwords?',
      'What is the longest password the algorithm actually uses?',
    ],
    approach: [
      'Choose argon2id or bcrypt (or PBKDF2 where a standard-library-only rule applies).',
      'Tune parameters so one hash takes a noticeable but acceptable time on production hardware, and measure it.',
      'Store a self-describing string: algorithm, parameters, salt, hash.',
      'On each successful login, rehash if the stored parameters are older than the current ones.',
      'Make unknown-user logins do equivalent work and return the same response as wrong passwords.',
    ],
    rulesOfThumb: [
      'Fast hashes (SHA-256, MD5) are for data integrity, never for passwords.',
      'Rate-limit login attempts too; slow hashing slows offline attacks, rate limits slow online ones.',
      'Slow hashing costs CPU per login: size it with your login rate and watch it for denial of service.',
    ],
    misconceptions: [
      {
        myth: 'Salting is enough, even with SHA-256.',
        reality: 'Salt stops precomputed tables but a GPU can still try billions of SHA-256 guesses per second; you also need a slow hash.',
      },
    ],
    models: ['think-like-an-attacker', 'estimate-first', 'reversible-decisions'],
  },
}
