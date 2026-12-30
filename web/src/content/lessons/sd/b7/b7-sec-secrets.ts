import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
)

// Secret holds a credential. Every way of printing it is redacted.
type Secret struct{ value string }

func (s Secret) LogValue() slog.Value { return slog.StringValue("[REDACTED]") }
func (s Secret) String() string       { return "[REDACTED]" }
func (s Secret) GoString() string     { return "Secret{[REDACTED]}" } // %#v too
func (s Secret) Reveal() string       { return s.value }              // the only way out, easy to grep for

// LoadSecret reads a secret from a file, as mounted by Kubernetes or a secrets agent.
func LoadSecret(path string) (Secret, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return Secret{}, fmt.Errorf("load secret: %w", err) // the path, never the content
	}
	v := strings.TrimRight(string(b), "\\r\\n")
	if v == "" {
		return Secret{}, errors.New("load secret: file is empty")
	}
	return Secret{value: v}, nil
}

// newAEAD returns AES-256-GCM with a random nonce prepended to each ciphertext.
func newAEAD(key []byte) cipher.AEAD {
	block, err := aes.NewCipher(key)
	if err != nil {
		panic(err)
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		panic(err)
	}
	return aead
}

// Envelope is what gets stored: data encrypted with a DEK, and the DEK encrypted with the KEK.
type Envelope struct {
	WrappedDEK []byte
	Ciphertext []byte
}

// kms stands in for a key management service: the KEK never leaves it.
type kms struct{ kek []byte }

func (k kms) Wrap(dek []byte) []byte { return newAEAD(k.kek).Seal(nil, nil, dek, []byte("dek")) }
func (k kms) Unwrap(w []byte) ([]byte, error) {
	return newAEAD(k.kek).Open(nil, nil, w, []byte("dek"))
}

func Encrypt(k kms, plaintext, recordID []byte) Envelope {
	dek := make([]byte, 32)
	rand.Read(dek) // a fresh data key per record
	ct := newAEAD(dek).Seal(nil, nil, plaintext, recordID)
	return Envelope{WrappedDEK: k.Wrap(dek), Ciphertext: ct}
}

func Decrypt(k kms, e Envelope, recordID []byte) ([]byte, error) {
	dek, err := k.Unwrap(e.WrappedDEK)
	if err != nil {
		return nil, err
	}
	return newAEAD(dek).Open(nil, nil, e.Ciphertext, recordID)
}

func newKEK() []byte {
	b := make([]byte, 32)
	rand.Read(b)
	return b
}

func main() {
	// 1. A secret mounted as a file (the sandbox only lets us write under /tmp).
	dir, _ := os.MkdirTemp("", "secrets")
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "db-password")
	os.WriteFile(path, []byte("s3cr3t-hunter2\\n"), 0o400)

	pw, err := LoadSecret(path)
	if err != nil {
		panic(err)
	}
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{} // drop the timestamp so the output is stable
			}
			return a
		},
	}))
	log.Info("connecting", "user", "app", "password", pw)
	fmt.Printf("fmt: %v %#v, len(Reveal()) = %d\\n", pw, pw, len(pw.Reveal()))
	_, err = LoadSecret(filepath.Join(dir, "missing"))
	fmt.Println("missing file is an error:", err != nil)

	// 2. Envelope encryption.
	k := kms{kek: newKEK()}
	rec := []byte("user:42")
	env := Encrypt(k, []byte("4111 1111 1111 1111"), rec)
	fmt.Println("wrapped DEK bytes:", len(env.WrappedDEK), "ciphertext bytes:", len(env.Ciphertext))
	pt, err := Decrypt(k, env, rec)
	fmt.Printf("decrypt: %q %v\\n", pt, err)

	// 3. Authenticated: wrong record ID (AAD) or a flipped bit is detected.
	_, err = Decrypt(k, env, []byte("user:43"))
	fmt.Println("wrong record:", err)
	env.Ciphertext[len(env.Ciphertext)-1] ^= 1
	_, err = Decrypt(k, env, rec)
	fmt.Println("tampered:", err)
	env.Ciphertext[len(env.Ciphertext)-1] ^= 1

	// 4. Rotating the KEK re-wraps the small DEK; the bulk ciphertext is untouched.
	newK := kms{kek: newKEK()}
	before := bytes.Clone(env.Ciphertext)
	dek, _ := k.Unwrap(env.WrappedDEK)
	env.WrappedDEK = newK.Wrap(dek)
	pt, err = Decrypt(newK, env, rec)
	fmt.Printf("after KEK rotation: %q %v, data re-encrypted: %v\\n", pt, err, !bytes.Equal(before, env.Ciphertext))
	_, err = Decrypt(k, env, rec)
	fmt.Println("old KEK can no longer unwrap:", err != nil)
}`

const loadStarter = `package main

import (
	"fmt"
	"log/slog"
	"os"
)

// Secret holds a credential. TODO: make every way of printing it redacted:
// slog (LogValue), %v and %s (String) and %#v (GoString).
type Secret struct{ value string }

// Reveal returns the raw value. It is the only method that may.
func (s Secret) Reveal() string { return s.value }

// LoadSecret reads a secret from a mounted file.
// TODO: trim a trailing "\\n" or "\\r\\n", and return an error for an empty secret.
// Errors must mention the path, never the content.
func LoadSecret(path string) (Secret, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return Secret{}, err
	}
	return Secret{value: string(b)}, nil
}

func main() {
	f, _ := os.CreateTemp("", "secret-*")
	f.WriteString("hunter2\\n")
	f.Close()
	defer os.Remove(f.Name())

	s, err := LoadSecret(f.Name())
	fmt.Printf("%v %q %v\\n", s, s.Reveal(), err)
	slog.Info("loaded", "secret", s)
}`

const loadSolution = `package main

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
)

// Secret holds a credential. Every way of printing it is redacted.
type Secret struct{ value string }

const redacted = "[REDACTED]"

func (s Secret) LogValue() slog.Value { return slog.StringValue(redacted) }
func (s Secret) String() string       { return redacted }
func (s Secret) GoString() string     { return "Secret{" + redacted + "}" }

// Reveal returns the raw value. It is the only method that may.
func (s Secret) Reveal() string { return s.value }

// LoadSecret reads a secret from a mounted file.
// Errors mention the path, never the content.
func LoadSecret(path string) (Secret, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return Secret{}, fmt.Errorf("load secret %s: %w", path, err)
	}
	v := strings.TrimSuffix(strings.TrimSuffix(string(b), "\\n"), "\\r")
	if v == "" {
		return Secret{}, errors.New("load secret " + path + ": empty")
	}
	return Secret{value: v}, nil
}

func main() {
	f, _ := os.CreateTemp("", "secret-*")
	f.WriteString("hunter2\\n")
	f.Close()
	defer os.Remove(f.Name())

	s, err := LoadSecret(f.Name())
	fmt.Printf("%v %q %v\\n", s, s.Reveal(), err)
	slog.Info("loaded", "secret", s)
}`

const loadTest = `package main

import (
	"bytes"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"testing"
)

func writeSecret(t *testing.T, content string) string {
	t.Helper()
	f, err := os.CreateTemp("", "secret-*")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Remove(f.Name()) })
	if _, err := f.WriteString(content); err != nil {
		t.Fatal(err)
	}
	f.Close()
	return f.Name()
}

func TestTrimsTrailingNewline(t *testing.T) {
	for _, in := range []string{"hunter2", "hunter2\\n", "hunter2\\r\\n"} {
		s, err := LoadSecret(writeSecret(t, in))
		if err != nil || s.Reveal() != "hunter2" {
			t.Errorf("LoadSecret(%q) = %q, %v; want \\"hunter2\\", nil", in, s.Reveal(), err)
		}
	}
}

func TestEmptyAndMissingAreErrors(t *testing.T) {
	if _, err := LoadSecret(writeSecret(t, "\\n")); err == nil {
		t.Error("an empty secret file must be an error")
	}
	if _, err := LoadSecret(writeSecret(t, "x") + "-missing"); err == nil {
		t.Error("a missing file must be an error")
	}
}

func TestFmtIsRedacted(t *testing.T) {
	s, err := LoadSecret(writeSecret(t, "hunter2\\n"))
	if err != nil {
		t.Fatal(err)
	}
	type config struct {
		User     string
		Password Secret
	}
	for _, out := range []string{
		fmt.Sprintf("%v", s), fmt.Sprintf("%s", s), fmt.Sprintf("%+v", s), fmt.Sprintf("%#v", s),
		fmt.Sprint(s), fmt.Sprintf("%+v", config{"app", s}),
	} {
		if strings.Contains(out, "hunter2") {
			t.Errorf("formatted output leaks the secret: %s", out)
		}
	}
}

func TestSlogIsRedacted(t *testing.T) {
	s, err := LoadSecret(writeSecret(t, "hunter2\\n"))
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	slog.New(slog.NewJSONHandler(&buf, nil)).Info("connect", "password", s)
	slog.New(slog.NewTextHandler(&buf, nil)).Info("connect", "password", s)
	out := buf.String()
	if strings.Contains(out, "hunter2") {
		t.Errorf("log output leaks the secret: %s", out)
	}
	if strings.Count(out, "[REDACTED]") != 2 {
		t.Errorf("want the value logged as [REDACTED] by both handlers, got: %s", out)
	}
}`

export const lesson: Lesson = {
  id: 'b7-sec-secrets',
  moduleId: 'b7-m6-secrets-transport',
  title: 'Secrets management',
  minutes: 14,
  objectives: [
    'Say where secrets should live (a secret store) and where they must not (source code, images, logs, plain environment dumps)',
    'Compare ways a secret reaches a process: environment variables, mounted files, and fetching from a secrets API',
    'Explain why Kubernetes Secrets are only base64-encoded unless encryption at rest is configured, and how RBAC limits who can read them',
    'Design rotation, including dynamic short-lived credentials, without downtime',
    'Implement envelope encryption (DEK + KEK) with AES-GCM and keep secrets out of logs with slog.LogValuer',
  ],
  skills: ['security', 'cloud'],
  intro: md(
    "A **secret** is any value that grants access: database passwords, API keys, TLS private keys, signing keys, OAuth client secrets. Leaked secrets are one of the most common root causes of breaches, and most leaks are mundane: a key committed to Git, a password printed in a log line, a `.env` file baked into a container image, a debug endpoint that dumps the environment.",
    "Secrets management answers four questions. **Where is the secret stored** (a dedicated secret store, encrypted, with an audit log)? **How does it reach the process** that needs it, and only that process? **How is it rotated**, ideally without a deploy and without downtime? **How is it kept from leaking** through logs, errors, crash dumps and images? This lesson covers each, plus **envelope encryption**, the pattern every cloud KMS uses to encrypt large amounts of data with keys you never see.",
  ),
  analogy: md(
    "A hotel. The master keys live in a safe in the back office (the **secret store**), not under the doormat (the source code). Guests get a key card that only opens their room and expires at checkout (a **scoped, short-lived credential**). When a card is lost, reception re-codes the lock and issues a new card (**rotation**). And the front desk never reads room codes out loud in the lobby (**redaction in logs**). Envelope encryption is a lockbox: the valuables are locked with a cheap per-box key, and only that small key is kept in the safe.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    caption: md(
      "Simulation (model). In Kubernetes, a Secret object is stored by the API server in **etcd**. The kubelet on the node fetches the Secrets that a pod references and exposes them as files in a volume or as environment variables. So the secret's path is: etcd → API server → kubelet → container. Each hop needs protection: encryption at rest in etcd, RBAC on who may `get` Secrets, and node isolation.",
    ),
  },
  internals: md(
    "### Where secrets live",
    "- **Not in code or images.** Anything in Git history or an image layer should be treated as public: rotate it, don't just delete the commit.\n- **A secret store**: HashiCorp Vault, AWS Secrets Manager, Google Secret Manager, Azure Key Vault, or Kubernetes Secrets (with the caveats below). What you want from it: encryption at rest, fine-grained access control per secret, an **audit log** of every read, versioning, and rotation support.\n- **Kubernetes Secrets**: the docs warn that Secrets are, by default, **stored unencrypted** in etcd; the `data` field is only **base64-encoded**, which is an encoding, not encryption. Anyone who can read etcd or its backups, or who has `get`/`list` on Secrets in a namespace (or can create a pod there that mounts them), can read them. Configure **encryption at rest** (an `EncryptionConfiguration`, ideally with a KMS provider), restrict RBAC, and consider an external store synced in.",
    "### How a secret reaches the process",
    "- **Environment variables** (12-factor config): simple and universal, but they are inherited by child processes, show up in `/proc/<pid>/environ` for the same user, in crash reports and in debug dumps of the environment, and cannot change without a restart.\n- **Mounted files** (a Kubernetes Secret volume, a Vault Agent sidecar, a CSI secrets driver): can be read with file permissions, and Kubernetes updates mounted Secret volumes when the Secret changes (eventually; not for `subPath` mounts, and never for env vars). The process re-reads the file to pick up a rotated value.\n- **Fetching from the store's API at startup or on demand**: the process authenticates with its **workload identity** (a Kubernetes service account token, a cloud IAM role) instead of a bootstrap password. This avoids the \"secret zero\" problem: you need no secret to get your secrets.",
    "### Least privilege and rotation",
    "Each service gets its own credentials with only the permissions it needs, so a leak is contained and the audit log names the culprit. Rotation must be routine, not an emergency procedure: support **two valid versions at once** (create new, deploy/reload consumers, verify, revoke old). Better still are **dynamic secrets**: Vault's database secrets engine, for example, creates a unique database user with a lease for each requester and drops it when the lease expires, so there is nothing long-lived to steal.",
    "### Envelope encryption",
    "A KMS (cloud KMS, an HSM, Vault Transit) holds a **key-encryption key (KEK)** that never leaves it. To encrypt data you generate a random **data-encryption key (DEK)** locally, encrypt the data with it (AES-256-GCM), ask the KMS to **wrap** (encrypt) the DEK with the KEK, and store the wrapped DEK next to the ciphertext. To decrypt, ask the KMS to unwrap the DEK, then decrypt locally. Benefits: bulk data never travels to the KMS, each record or file can have its own DEK, every unwrap is an audited, access-controlled KMS call, and rotating the KEK only re-wraps small DEKs, not terabytes of data.",
  ),
  deepDive: md(
    "### AEAD and associated data",
    "AES-GCM is an **AEAD** (authenticated encryption with associated data): `Open` fails if a single bit of the ciphertext changed, and it also authenticates **associated data** that is not encrypted, such as a record ID. Binding the record ID as associated data stops an attacker with database write access from swapping an encrypted value from one row into another: it will not decrypt under the wrong ID. GCM needs a **unique nonce** per key; Go's `cipher.NewGCMWithRandomNonce` (Go 1.24+) generates a random 96-bit nonce and prepends it, and its docs limit one key to 2³² messages. A fresh DEK per record keeps you far from that limit.",
    "### Never roll your own",
    "Use the AEADs in `crypto/cipher` (or `golang.org/x/crypto/chacha20poly1305`), never ECB, never unauthenticated CBC/CTR, and never a key derived from a password with a plain hash. For password storage use a password hashing function (bcrypt, scrypt or Argon2id; these live in `golang.org/x/crypto`). Prefer the KMS's own envelope API or a vetted library such as Google Tink when one exists.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'How a secret reaches a service, and where envelope keys live',
        design: {
          nodes: [
            { id: 'ci', kind: 'worker', label: 'CI/CD (no secrets in images)', x: 110, y: 110 },
            { id: 'store', kind: 'secret-manager', label: 'Secret store (Vault / cloud)', x: 470, y: 110, config: { 'encrypted at rest': true, 'audit log': 'every read', versions: 'current + previous' } },
            { id: 'kms', kind: 'secret-manager', label: 'KMS (holds the KEK)', x: 830, y: 110, config: { 'key leaves KMS': false, operations: 'wrap / unwrap' } },
            { id: 'svc', kind: 'go-service', label: 'billing service', x: 470, y: 330, replicas: 3, config: { identity: 'service account billing', 'secret source': 'mounted file, re-read on change', logging: 'slog.LogValuer redaction' } },
            { id: 'db', kind: 'postgres', label: 'billing DB', x: 250, y: 500, config: { credentials: 'dynamic, 1h lease' } },
            { id: 'blob', kind: 'object-storage', label: 'Encrypted documents', x: 700, y: 500, config: { stored: 'ciphertext + wrapped DEK' } },
            { id: 'mon', kind: 'monitoring', label: 'Audit + alerts', x: 830, y: 330 },
          ],
          edges: [
            { id: 'e1', from: 'svc', to: 'store', protocol: 'https', label: 'auth with workload identity' },
            { id: 'e2', from: 'svc', to: 'kms', protocol: 'https', label: 'wrap / unwrap DEK' },
            { id: 'e3', from: 'svc', to: 'db', protocol: 'sql', label: 'TLS, short-lived user' },
            { id: 'e4', from: 'svc', to: 'blob', protocol: 's3' },
            { id: 'e5', from: 'store', to: 'mon', protocol: 'otlp', async: true, label: 'audit events' },
            { id: 'e6', from: 'ci', to: 'store', protocol: 'https', label: 'deploy references, not values' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Store an encrypted document',
              steps: [
                { edge: 'e1', note: 'At startup the service authenticates with its workload identity (no bootstrap password) and gets a lease on database credentials.' },
                { edge: 'e1', reverse: true },
                { edge: 'e2', note: 'For a new document it generates a random DEK locally and asks the KMS to wrap it with the KEK.' },
                { edge: 'e2', reverse: true, note: 'Only the wrapped DEK comes back. The plaintext DEK is used once in memory and dropped.' },
                { edge: 'e4', note: 'Ciphertext (AES-256-GCM) and wrapped DEK are stored together; the KEK never left the KMS.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The trust boundaries are the edges: the service proves **who it is** to the secret store and the KMS, every read is audited, and the data store only ever sees ciphertext. CI/CD deploys references to secrets (names, versions), never their values.",
    ),
  },
  tradeoffs: md(
    "### Environment variables vs mounted files vs API",
    "Env vars are the most portable and the 12-factor default, and are fine for low-risk config; but they leak easily (child processes, debug dumps) and need a restart to rotate. Mounted files can be rotated in place and protected with file permissions, at the cost of file-watching or periodic re-reads. Fetching from an API gives dynamic, per-instance credentials and the best audit trail, but adds a startup dependency: if the store is down, new instances cannot start, so cache or retry carefully.",
    "### Kubernetes Secrets vs an external store",
    "Kubernetes Secrets need no extra system and integrate with pods natively, but you must configure encryption at rest and RBAC yourself, and they lack versioning and rich audit. An external store gives rotation, leases and audit, but is another critical dependency to run (or pay for). Many teams use an external store as the source of truth and sync into Kubernetes (or mount via CSI).",
    "### Static vs dynamic credentials",
    "Static credentials are simple and work with any system, but live until someone rotates them. Dynamic credentials limit damage to the lease time and attribute every action to one instance, but need the target system to support programmatic user creation and add load on the secret store.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `level=INFO msg=connecting user=app password=[REDACTED]
fmt: [REDACTED] Secret{[REDACTED]}, len(Reveal()) = 14
missing file is an error: true
wrapped DEK bytes: 60 ciphertext bytes: 47
decrypt: "4111 1111 1111 1111" <nil>
wrong record: cipher: message authentication failed
tampered: cipher: message authentication failed
after KEK rotation: "4111 1111 1111 1111" <nil>, data re-encrypted: false
old KEK can no longer unwrap: true`,
  },
  walkthrough: [
    { lines: [16, 22], text: "`Secret` wraps the value in an unexported field and implements `slog.LogValuer`, `fmt.Stringer` and `fmt.GoStringer`, so `slog`, `%v`, `%s` and `%#v` all print `[REDACTED]`. `Reveal` is the one deliberate exit, easy to find in code review." },
    { lines: [24, 35], text: "`LoadSecret` reads a mounted file, trims the trailing newline that editors and `echo` add (a classic cause of \"wrong password\" bugs), and rejects empty values. Its errors mention the path, never the content." },
    { lines: [37, 48], text: "`newAEAD` builds AES-GCM with `cipher.NewGCMWithRandomNonce`: a 32-byte key selects AES-256, and each `Seal` prepends a fresh random 12-byte nonce, so the caller cannot reuse a nonce by mistake." },
    { lines: [50, 62], text: "An `Envelope` is what you store. The `kms` type stands in for a real KMS: its KEK never leaves it, callers can only ask it to wrap or unwrap a DEK. In production these two methods are API calls (with IAM checks and an audit entry each)." },
    { lines: [64, 77], text: "`Encrypt` generates a new 32-byte DEK per record, encrypts the data with it, binding `recordID` as associated data, and stores only the wrapped DEK. `Decrypt` reverses it. Sizes: 12-byte nonce + 32-byte DEK + 16-byte tag = 60; 12 + 19 + 16 = 47 for the 19-byte card number." },
    { lines: [85, 107], text: "The secret is written to a temporary file (standing in for a Kubernetes volume mount) and loaded. A text handler without the timestamp shows that `slog` calls `LogValue`, and `fmt` calls `String`/`GoString`. Only the length of the revealed value is printed." },
    { lines: [109, 123], text: "Encrypt and decrypt a record. Decrypting with a different record ID, or after flipping one bit, fails with `cipher: message authentication failed`: GCM detects both, which is why you use an AEAD rather than bare encryption." },
    { lines: [125, 133], text: "**KEK rotation**: unwrap the DEK with the old KEK, wrap it with the new one. The bulk ciphertext is byte-for-byte unchanged, yet the data now decrypts only via the new KEK. Real KMSs also keep old key versions for decryption until you re-wrap everything." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. Delete the `LogValue` method (line 19). The log line still prints `[REDACTED]`, because `slog`'s text handler falls back to `fmt`, which calls `String`. Now also delete `String` (line 20): the log line prints `password={value:s3cr3t-hunter2}`. Every formatting path is a leak path; test them all.\n2. In `Decrypt` (line 76) pass `nil` instead of `recordID` as the associated data. Decryption of the correct record now fails too, because associated data must match exactly what was used to encrypt.\n3. In `Encrypt`, replace `rand.Read(dek)` by leaving `dek` all zeros. The program still \"works\", which is the danger: every record now shares a predictable key. Encryption bugs rarely produce errors; they produce output that looks fine. That is why you use a KMS API or a vetted library instead of hand-rolled code paths.",
      "**Thought experiment:** an engineer pastes an API key into a public repository and deletes it in the next commit 5 minutes later. What must happen now? (Answer: treat it as leaked. Revoke and rotate it immediately, check the provider's audit log for use in that window, and only then clean history. Automated scanners find public keys within minutes.)",
    ),
  },
  production: md(
    "### Checklist",
    "- **Detect leaks early**: secret scanning in CI and pre-commit hooks, and push protection on the Git host. Never log request headers such as `Authorization` or cookies wholesale.\n- **Restrict and audit reads**: one identity per service, least-privilege policies per secret path, alerts on unusual reads (a new identity, a spike, reads from outside the cluster).\n- **Rotation drills**: rotate each class of secret on a schedule and after every staff departure or suspected leak. A rotation that has never been exercised will fail during the incident that needs it.\n- **Kubernetes**: enable encryption at rest with a KMS provider, restrict `get`/`list`/`watch` on Secrets (and who may create pods that mount them), prefer volume mounts over env vars, and set `automountServiceAccountToken: false` for pods that do not call the API.\n- **Memory and crash dumps**: secrets in process memory can appear in core dumps and heap profiles; protect profiling endpoints and dump storage like the secrets themselves.",
    "### Reloading a rotated file in Go",
    fence(`// Re-read a mounted secret periodically (or on fsnotify events) and swap it atomically.
var dbPassword atomic.Pointer[Secret]

func reload(path string) error {
	s, err := LoadSecret(path)
	if err != nil {
		return err // keep using the previous value; alert if this persists
	}
	dbPassword.Store(&s)
	return nil
}`),
  ),
  mistakes: [
    {
      title: 'Treating base64 as protection',
      wrong: `# kubectl get secret db -o yaml
data:
  password: czNjcjN0LWh1bnRlcjI=   # "it's encrypted"`,
      right: `# base64 is reversible by anyone:
#   echo czNjcjN0LWh1bnRlcjI= | base64 -d
# Protect Secrets with RBAC, encryption at rest (KMS provider) and audit logs.`,
      explanation: "Kubernetes base64-encodes Secret data so arbitrary bytes fit in YAML/JSON. It is not encryption, and by default Secrets are stored unencrypted in etcd. Anyone who can read the object, etcd, or an etcd backup has the value.",
    },
    {
      title: 'Logging a whole config or request struct',
      wrong: `slog.Info("starting", "config", cfg) // cfg.DBPassword is a string`,
      right: `type Config struct {
	DBUser     string
	DBPassword Secret // LogValue/String/GoString redact it
}
slog.Info("starting", "config", cfg)`,
      explanation: "Logging aggregates are the most common way secrets end up in log storage, which usually has far broader access than the secret store. Give secrets a type that redacts itself, so a careless log line is safe by construction.",
    },
    {
      title: 'Baking secrets into images or committing .env files',
      wrong: `COPY .env /app/.env   # Dockerfile`,
      right: `# Inject at runtime: a mounted Secret, a secrets agent, or the store's API.
# Add .env to .gitignore and .dockerignore; scan images and repos for secrets.`,
      explanation: "Image layers are permanent and images are copied to registries, caches and laptops. Deleting the file in a later layer does not remove it from the earlier one. Anything that ever reached an image or a public repo must be rotated.",
    },
    {
      title: 'Rotation that requires downtime',
      explanation: "If the database accepts only one password, rotating it means a window where some instances have the old one and fail. Support two valid credentials during rotation (two users, or dual passwords where the system supports it): create the new one, roll it out, verify, then revoke the old one.",
    },
  ],
  bestPractices: [
    "Keep secrets in a dedicated store with encryption at rest, per-secret access control and an audit log; never in code, images or Git.",
    "Give every service its own least-privilege identity and credentials; authenticate to the store with workload identity, not a bootstrap password.",
    "Prefer short-lived or dynamic credentials, and make rotation routine: two valid versions at once, reload without restarting.",
    "Wrap secrets in a type whose LogValue, String and GoString redact the value; never log raw headers, configs or environments.",
    "Use envelope encryption with a KMS for data at rest; use AEADs (AES-GCM) from the standard library, never hand-rolled crypto.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A Kubernetes Secret's `data.password` field is `aHVudGVyMg==`. Which statement is accurate by default?",
      options: [
        'The value is encrypted with the cluster CA key',
        'The value is base64-encoded; Secrets are stored unencrypted in etcd unless encryption at rest is configured',
        'Only the kubelet can decode the value',
        'The value is hashed, so it cannot be recovered',
      ],
      answer: 1,
      explanation: "base64 is an encoding. The Kubernetes docs warn that Secrets are stored unencrypted in the API server's data store by default; configure encryption at rest and RBAC.",
    },
    {
      kind: 'predict',
      prompt: "What does this program print?",
      code: `package main

import "fmt"

type Secret struct{ v string }

func (s Secret) String() string { return "[REDACTED]" }

type Config struct {
	User string
	Pass Secret
}

func main() {
	c := Config{"app", Secret{"hunter2"}}
	fmt.Printf("%v\\n", c)
	fmt.Printf("%#v\\n", c.Pass)
}`,
      answer: `{app [REDACTED]}
main.Secret{v:"hunter2"}`,
      explanation: "`%v` calls `String` on the nested exported field, so the first line is safe. `%#v` ignores `String` and uses `GoString` if present; without it, it prints the Go syntax of the struct, including the unexported field. Implement `GoString` too (and `LogValue` for slog).",
    },
    {
      kind: 'mcq',
      prompt: "In envelope encryption, what does rotating the KEK require you to rewrite?",
      options: [
        'All encrypted data, re-encrypted under new DEKs',
        'Only the wrapped DEKs: unwrap each with the old KEK and wrap it with the new one',
        'Nothing; the KMS rewrites stored ciphertexts automatically',
        'Only the plaintext DEKs kept in the database',
      ],
      answer: 1,
      explanation: "The data is encrypted with the DEK, which does not change. Only the small wrapped DEKs are re-wrapped. Plaintext DEKs are never stored.",
    },
    {
      kind: 'mcq',
      prompt: "Why are dynamic database credentials (a unique user per instance with a 1-hour lease) safer than one shared static password?",
      options: [
        'They use stronger hashing in the database',
        'A leaked credential expires on its own, and every action is attributable to one instance',
        'They do not need TLS',
        'They remove the need for a secret store',
      ],
      answer: 1,
      explanation: "Short lifetimes limit the window of misuse, and per-instance identities make audit logs useful and revocation targeted.",
    },
  ],
  exercises: [
    {
      id: 'b7-secrets-ex1',
      title: 'Load a mounted secret and never log it',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Finish `Secret` and `LoadSecret`:",
        "- `LoadSecret(path)` reads the file, removes one trailing `\\n` or `\\r\\n`, and returns an error for a missing file or an empty secret. Errors may mention the path, never the content.\n- Every way of printing a `Secret` must be redacted: `slog` (both JSON and text handlers), `%v`, `%s`, `%+v`, `%#v`, and a `Secret` nested in a struct printed with `%+v`. Use `slog.LogValuer`, `fmt.Stringer` and `fmt.GoStringer`.\n- `Reveal()` keeps returning the raw value.",
        "The tests write real temporary files with `os.CreateTemp` (the sandbox allows writes under `/tmp`).",
      ),
      starter: loadStarter,
      solution: loadSolution,
      hints: [
        "`strings.TrimSuffix(strings.TrimSuffix(s, \"\\n\"), \"\\r\")` removes one `\\n` or `\\r\\n`.",
        "`func (s Secret) LogValue() slog.Value { return slog.StringValue(\"[REDACTED]\") }`",
        "`%#v` does not call `String`; it calls `GoString` when the type implements `fmt.GoStringer`.",
      ],
      check: { type: 'test', testCode: loadTest },
      expectedOutputDescription: "`go test` passes: trimming, empty and missing files, and redaction through fmt and slog.",
    },
  ],
  realWorld: md(
    "- **Kubernetes** documents that Secrets are stored unencrypted in etcd by default, and describes encryption at rest with an `EncryptionConfiguration` (including KMS providers) and good practices such as least-privilege RBAC on Secrets.\n- **Google Cloud KMS** documents envelope encryption: data is encrypted with a DEK, and the DEK is wrapped with a KEK that stays in Cloud KMS. AWS KMS and Azure Key Vault use the same pattern.\n- **HashiCorp Vault's database secrets engine** generates database credentials dynamically, each with a lease after which Vault revokes them.\n- **The OWASP Secrets Management Cheat Sheet** covers centralization, rotation, least privilege, detection of leaked secrets, and handling secrets in CI/CD and containers.",
  ),
  goConnection: {
    lessons: ['l7-secrets', 'l7-security-crypto', 'l3-slog-advanced', 'l5-configuration', 'l5-env-vars'],
    note: md(
      "In Go, the redaction type is a small, powerful habit: `slog.LogValuer` controls structured logs, `fmt.Stringer` and `fmt.GoStringer` control `fmt`. Encryption uses `crypto/aes` with `crypto/cipher` (AES-GCM via `cipher.NewGCMWithRandomNonce`) and `crypto/rand` for keys; cloud KMS clients and Vault have official Go SDKs that implement the wrap/unwrap calls shown here. Password hashing (bcrypt, Argon2id) is in `golang.org/x/crypto`, outside the standard library.",
    ),
  },
  summary: [
    'Secrets belong in a dedicated store with encryption at rest, per-secret access control and an audit log; anything that reached Git or an image must be rotated.',
    'Kubernetes Secrets are base64-encoded, not encrypted, and stored unencrypted in etcd by default; configure encryption at rest and restrict RBAC.',
    'Deliver secrets by mounted file or the store API with workload identity; env vars are simple but leak easily and cannot rotate without a restart.',
    'Rotation must be routine: two valid versions at once, reload in place, and prefer short-lived dynamic credentials.',
    'Envelope encryption: data under a per-record DEK, DEK wrapped by a KEK that never leaves the KMS; rotating the KEK re-wraps only DEKs.',
    'Give secrets a Go type that redacts itself in slog and fmt.',
  ],
  furtherReading: [
    { title: 'Kubernetes: Secrets', url: 'https://kubernetes.io/docs/concepts/configuration/secret/', kind: 'official' },
    { title: 'Kubernetes: Encrypting Confidential Data at Rest', url: 'https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/', kind: 'official' },
    { title: 'Kubernetes: Good practices for Kubernetes Secrets', url: 'https://kubernetes.io/docs/concepts/security/secrets-good-practices/', kind: 'official' },
    { title: 'OWASP Secrets Management Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html', kind: 'official' },
    { title: 'Google Cloud KMS: Envelope encryption', url: 'https://cloud.google.com/kms/docs/envelope-encryption', kind: 'official' },
    { title: 'Vault: Database secrets engine', url: 'https://developer.hashicorp.com/vault/docs/secrets/databases', kind: 'official' },
    { title: 'The Twelve-Factor App: Config', url: 'https://12factor.net/config', kind: 'official' },
    { title: 'Go: package crypto/cipher', url: 'https://pkg.go.dev/crypto/cipher', kind: 'package' },
  ],
  glossary: ['sd-secrets-management', 'sd-k8s-secret', 'sd-least-privilege', 'sd-envelope-encryption'],
  thinking: {
    model:
      'Treat every secret as **already leaked, just not yet noticed**. The design goal is not perfect hiding; it is that any one secret is narrow in scope, short in life, logged when used, and cheap to replace. If rotating a secret is scary, it is already a liability.',
    questions: [
      'What does this secret unlock, and could it be narrower or replaced by workload identity entirely?',
      'Every place it has ever been: Git history, images, CI logs, env dumps, crash reports?',
      'How does it reach the process, and who else on the machine or cluster can read it there?',
      'How would we rotate it today, and does that need a deploy or downtime?',
      'Would we know if it were used from somewhere unexpected?',
    ],
    approach: [
      'Inventory secrets with owner, scope, consumers and last rotation date.',
      'Move each into a secret store with per-secret access control and an audit log; anything that touched Git or an image gets rotated, not just deleted.',
      'Deliver it by mounted file or store API using the workload\'s identity, and give it a Go type that redacts itself in logs.',
      'Make rotation routine: support two valid versions at once, reload without restart, prefer short-lived dynamic credentials.',
      'For bulk data, use envelope encryption so the master key never leaves the KMS and key rotation re-wraps only data keys.',
    ],
    rulesOfThumb: [
      'Deleting a leaked secret from the repo does nothing; history, forks and caches keep it. Rotate.',
      'base64 is an encoding; a Kubernetes Secret is plaintext to anyone who can read it unless encryption at rest and RBAC say otherwise.',
      'Environment variables are fine for small setups, but they leak into child processes and debug output and need a restart to change.',
      'A credential that expires in an hour needs far less protection than one that lives for years.',
    ],
    misconceptions: [
      {
        myth: 'Encrypting the secret in the repo makes it safe to commit.',
        reality: 'You have moved the problem to the decryption key. It can work (sealed secrets, SOPS) only if that key is properly managed and rotatable.',
      },
    ],
    models: ['blast-radius', 'think-like-an-attacker', 'what-if-it-fails'],
  },
}
