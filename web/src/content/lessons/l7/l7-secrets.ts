import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-secrets',
  moduleId: 'l7-m23-secrets',
  title: 'Handling secrets safely',
  minutes: 14,
  glossary: ['sd-secrets-management', 'sd-k8s-secret', 'sd-least-privilege', 'log-valuer', 'slog', 'sd-envelope-encryption'],
  objectives: [
    'Keep credentials out of source code, container images and build logs',
    'Choose between environment variables, mounted files and a secret manager',
    'Design a Secret type that redacts itself in fmt, encoding/json and log/slog',
    'Support rotation without a restart, and apply least privilege to credentials',
  ],
  skills: ['security', 'production'],
  intro: md(
    "A **secret** is any value that grants access: database passwords, API keys, signing keys, OAuth client secrets, TLS private keys. The rule for production services is simple to state and easy to break: a secret must exist only in the running process and in the system that issued it. Not in git, not in the Docker image, not in CI logs, not in your application logs, not in an error message returned to a client.",
    "Go gives you no special secret type, but it gives you the hooks to build one. `fmt` calls `String` and `GoString`, `encoding/json` calls `MarshalJSON`, and `log/slog` calls `LogValue`. A small `Secret` type that implements all four turns \"don't log the password\" from a code-review rule into something the compiler and libraries enforce for you.",
  ),
  analogy: md(
    "Think of a hotel key card. Reception (the secret manager) issues it, it opens only your room (least privilege), it expires at checkout (rotation), and you don't photocopy it and pin it to the lobby noticeboard (commit it to git). If it is lost, reception cancels it and cuts a new one without rebuilding the hotel.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
          { name: 'fmt.GoStringer', methods: [{ sig: 'GoString() string' }] },
          { name: 'slog.LogValuer', methods: [{ sig: 'LogValue() slog.Value' }] },
          { name: 'json.Marshaler', methods: [{ sig: 'MarshalJSON() ([]byte, error)' }] },
        ],
        types: [
          {
            name: 'Secret',
            methods: [
              { sig: 'String() string', receiver: 'value' },
              { sig: 'GoString() string', receiver: 'value' },
              { sig: 'LogValue() slog.Value', receiver: 'value' },
              { sig: 'MarshalJSON() ([]byte, error)', receiver: 'value' },
              { sig: 'Reveal() string', receiver: 'value' },
            ],
          },
          {
            name: 'string',
            methods: [],
          },
        ],
      },
    },
    caption: md(
      "Connect `Secret` to each interface: every output path in the standard library (`%v`/`%s`, `%#v`, slog, JSON) has its own interface, and a redacting type must satisfy **all** of them. A plain `string` satisfies none, so it prints as-is everywhere. The methods use **value receivers**, so both `Secret` and `*Secret` redact.",
    ),
  },
  internals: md(
    "### Where secrets come from",
    "- **Environment variables.** Simple and universal (`os.Getenv`, `os.LookupEnv`). Downsides: they are inherited by every child process, they show up in `/proc/<pid>/environ` for the same user, crash reporters and debug endpoints sometimes dump them, and they never change while the process runs.\n- **Mounted files.** Kubernetes Secrets, Docker secrets and Vault Agent can write secrets to files on a tmpfs volume. Read them with `os.ReadFile` and trim the trailing newline. Kubernetes updates mounted Secret volumes in place when the Secret changes (not for `subPath` mounts), which makes rotation without a restart possible.\n- **Secret manager API.** HashiCorp Vault, AWS Secrets Manager, Google Secret Manager, Azure Key Vault. The service authenticates with its workload identity, fetches secrets at start-up and refreshes them. Some (Vault's database engine) mint short-lived, per-instance credentials.",
    fence(`// A file-mounted secret: Kubernetes writes the value to a file in a tmpfs volume.
func readSecretFile(path string) (Secret, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return Secret{}, fmt.Errorf("read secret %s: %w", path, err) // the path, never the value
	}
	v := strings.TrimRight(string(b), "\\r\\n")
	if v == "" {
		return Secret{}, fmt.Errorf("secret %s is empty", path)
	}
	return NewSecret(v), nil
}`),
    "### How the redaction hooks work",
    "- `fmt` checks, for `%v`, `%s`, `%q`, `%x` and `%X`, whether the operand implements `error` or `fmt.Stringer`, and uses that. For `%#v` it uses `fmt.GoStringer` instead, and **without `GoString` it prints the struct fields, plaintext included**. Other verbs such as `%d` do not call `String` at all.\n- `encoding/json` calls `MarshalJSON` if present. Without it, an unexported field is simply omitted, which hides the secret but also silently produces `{}`.\n- `log/slog` resolves any value implementing `slog.LogValuer` before a handler sees it, so `LogValue` works with the text handler, the JSON handler and third-party handlers.",
    "None of this is magic: these are ordinary interface checks done with type assertions at run time. That is why the type of the field matters. A secret held in a `string` has no methods to hook into.",
  ),
  deepDive: md(
    "### Rotation without a restart",
    "Rotation means a new credential is issued, both old and new are valid for an overlap window, services switch to the new one, and then the old one is revoked. Your service must cope with the switch. A common pattern is to keep the current secret behind an `atomic.Pointer` and refresh it from the mounted file or the manager on a timer:",
    fence(`type RotatingSecret struct {
	cur atomic.Pointer[Secret]
}

func (r *RotatingSecret) Get() Secret { return *r.cur.Load() }

func (r *RotatingSecret) Refresh(path string) error {
	s, err := readSecretFile(path)
	if err != nil {
		return err // keep using the old value; alert if this persists
	}
	r.cur.Store(&s)
	return nil
}`),
    "For database passwords, a pool that has already authenticated keeps its connections; only new connections use the new password. `database/sql` lets you supply a `driver.Connector` whose `Connect` method reads the current secret each time, and `SetConnMaxLifetime` bounds how long old connections live.",
    "### Least privilege",
    "Give each service its own credential with only the permissions it needs: a read-only database user for a reporting service, a bucket-scoped key rather than an account-wide one. Then a leaked secret has a small blast radius, and the audit log tells you which service it came from.",
    "### Detection",
    "Assume a secret will leak eventually. Run a secret scanner in CI and as a pre-commit hook (for example gitleaks, or GitHub secret scanning), and know how to rotate every credential quickly. Deleting a commit does not un-leak a secret: rotate it.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
)

// Secret holds a sensitive string and refuses to print it.
type Secret struct{ value string }

func NewSecret(v string) Secret { return Secret{value: v} }

// Reveal is the only way to get the plaintext back.
func (s Secret) Reveal() string { return s.value }

func (Secret) String() string               { return "[REDACTED]" }
func (Secret) GoString() string             { return "Secret([REDACTED])" }
func (Secret) LogValue() slog.Value         { return slog.StringValue("[REDACTED]") }
func (Secret) MarshalJSON() ([]byte, error) { return []byte(\`"[REDACTED]"\`), nil }

type Config struct {
	DBUser     string
	DBPassword Secret
}

func loadConfig(getenv func(string) string) (Config, error) {
	pw := strings.TrimSpace(getenv("DB_PASSWORD"))
	if pw == "" {
		return Config{}, errors.New("DB_PASSWORD is not set")
	}
	return Config{DBUser: getenv("DB_USER"), DBPassword: NewSecret(pw)}, nil
}

func main() {
	env := map[string]string{"DB_USER": "orders", "DB_PASSWORD": "s3cr3t-Pa55\\n"}
	cfg, err := loadConfig(func(k string) string { return env[k] })
	if err != nil {
		fmt.Println("config:", err)
		return
	}

	fmt.Printf("%v\\n%+v\\n%#v\\n", cfg, cfg, cfg)
	b, _ := json.Marshal(cfg)
	fmt.Println(string(b))

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{} // drop the timestamp so output is stable
			}
			return a
		},
	}))
	logger.Info("connecting", "user", cfg.DBUser, "password", cfg.DBPassword)

	fmt.Println("plaintext length:", len(cfg.DBPassword.Reveal()))

	_, err = loadConfig(func(string) string { return "" })
	fmt.Println("config:", err)
}`,
    expectedOutput: `{orders [REDACTED]}
{DBUser:orders DBPassword:[REDACTED]}
main.Config{DBUser:"orders", DBPassword:Secret([REDACTED])}
{"DBUser":"orders","DBPassword":"[REDACTED]"}
{"level":"INFO","msg":"connecting","user":"orders","password":"[REDACTED]"}
plaintext length: 11
config: DB_PASSWORD is not set`,
  },
  walkthrough: [
    { lines: [12, 18], text: "`Secret` wraps the plaintext in an **unexported** field, so other packages cannot read it directly. `Reveal` is the single, greppable exit point: code review can check every call site." },
    { lines: [20, 23], text: "Four one-line methods cover the four ways a value gets printed: `%v`/`%s` (`String`), `%#v` (`GoString`), slog (`LogValue`) and JSON (`MarshalJSON`)." },
    { lines: [30, 36], text: "`loadConfig` takes a `getenv` function instead of calling `os.Getenv` directly, so tests can inject values. It trims the trailing newline that `echo` and many secret files add, and fails fast when the secret is missing. The error names the variable, never the value." },
    { lines: [39, 44], text: "A fake environment stands in for the real one. Notice the `\\n` at the end of the password, a classic source of \"the password is right but auth fails\" bugs." },
    { lines: [46, 48], text: "All three `fmt` verbs and `json.Marshal` print `[REDACTED]`, even though the `Secret` is nested inside `Config`: each library asks the field's type how to format it." },
    { lines: [50, 58], text: "The JSON slog handler resolves `LogValuer` values. `ReplaceAttr` drops the time key only so this output is reproducible; production logs keep it." },
    { lines: [60, 63], text: "`Reveal` is used where the plaintext is genuinely needed (here only its length, 11, the trailing newline was trimmed). The second `loadConfig` call shows the start-up failure path." },
  ],
  mistakes: [
    {
      title: 'Baking secrets into the image',
      wrong: `# Dockerfile
FROM golang:1.27 AS build
ENV DB_PASSWORD=s3cr3t-Pa55
COPY .env /app/.env`,
      right: `# Dockerfile: no secrets at build time.
# Inject at run time instead, e.g. in a Kubernetes Pod spec:
#   env:
#   - name: DB_PASSWORD
#     valueFrom:
#       secretKeyRef: {name: orders-db, key: password}`,
      explanation: md(
        "Anything in an `ENV` instruction or a copied file is stored in an image layer, and `docker history` or unpacking the image reveals it to anyone who can pull the image. Images are pushed to registries, cached on CI runners and copied between environments.",
        "Build images without secrets and inject them at run time. If a build genuinely needs a credential (a private module proxy), use BuildKit secret mounts (`RUN --mount=type=secret,...`), which are not written to the image.",
      ),
    },
    {
      title: 'Redacting %v but forgetting %#v',
      wrong: `type Secret struct{ value string }

func (Secret) String() string { return "[REDACTED]" }

fmt.Printf("%#v\\n", cfg)
// main.Config{User:"app", Pw:main.Secret{value:"hunter2"}}`,
      right: `func (Secret) String() string   { return "[REDACTED]" }
func (Secret) GoString() string { return "Secret([REDACTED])" }

fmt.Printf("%#v\\n", cfg)
// main.Config{User:"app", Pw:Secret([REDACTED])}`,
      explanation: "`%#v` ignores `String` and uses `GoString`; without it, `fmt` prints the struct fields, including unexported ones. The same applies to verbs like `%d`, which print `{%!d(string=hunter2)}`. Implement `GoString` too, and test every output path, as the exercise below does.",
    },
    {
      title: 'Logging the request or the error that contains the secret',
      wrong: `req.Header.Set("Authorization", "Bearer "+token.Reveal())
// ...
slog.Error("upstream call failed", "request", req.Header)

// or: return fmt.Errorf("login %s:%s failed", user, pass.Reveal())`,
      right: `slog.Error("upstream call failed",
	"url", req.URL.Redacted(), // url.URL.Redacted masks a password in the URL
	"status", resp.StatusCode)

// errors name the credential, never its value:
return fmt.Errorf("login as %s failed: %w", user, err)`,
      explanation: "Once `Reveal` has been called, the plaintext is an ordinary string again and nothing protects it. Log identifiers and outcomes, not headers, bodies or connection strings. `(*url.URL).Redacted()` replaces a URL's password with `xxxxx`, useful for DSNs in URL form.",
    },
  ],
  bestPractices: [
    "Never commit secrets, never put them in `ENV`/`ARG` or copied files in a Dockerfile; inject them at run time.",
    "Wrap secrets in a type that implements `String`, `GoString`, `LogValue` and `MarshalJSON`, and keep one explicit `Reveal` method.",
    "Prefer mounted files or a secret manager over environment variables for high-value secrets; both can support rotation.",
    "Give each service its own least-privilege credential so a leak has a small, attributable blast radius.",
    "Fail fast at start-up when a required secret is missing or empty, with an error that names it but never prints it.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`Token` only implements `String`. What does this print?',
      code: `package main

import "fmt"

type Token struct{ v string }

func (Token) String() string { return "***" }

func main() {
	t := Token{"abc"}
	fmt.Printf("%v %s %#v\\n", t, t, t)
}`,
      answer: '*** *** main.Token{v:"abc"}',
      explanation: "`%v` and `%s` use `String`. `%#v` looks for `GoString`; there isn't one, so `fmt` prints the Go-syntax representation of the struct, including the unexported field. That is a leak.",
    },
    {
      kind: 'mcq',
      prompt: 'A Kubernetes Secret is rotated. Which way of consuming it lets a running Go process see the new value without a restart?',
      options: [
        'An environment variable populated with `secretKeyRef`',
        'A Secret volume mounted as a directory, re-read periodically by the process',
        'A value baked into the container image at build time',
        'A Secret volume mounted with `subPath`',
      ],
      answer: 1,
      explanation: "Environment variables are fixed when the process starts. Kubernetes updates projected keys of a mounted Secret volume in place (eventually), but not files mounted with `subPath`. The process still has to re-read the file.",
    },
    {
      kind: 'findbug',
      prompt: 'This service keeps the password in a `Secret` type that redacts itself correctly. Which line still leaks it?',
      code: `func connect(cfg Config) (*sql.DB, error) {
	dsn := fmt.Sprintf("postgres://%s:%s@%s/orders",
		cfg.DBUser, cfg.DBPassword.Reveal(), cfg.DBHost)
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", dsn, err)
	}
	slog.Info("db configured", "user", cfg.DBUser, "password", cfg.DBPassword)
	return db, nil
}`,
      bugLines: [6],
      explanation: "The DSN string contains the revealed password, and the error message embeds the whole DSN, so it ends up in logs and possibly in responses. Line 8 is fine: `cfg.DBPassword` is a `Secret`, which logs as `[REDACTED]`. Mention the host or user in errors instead of the DSN.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is a separate database user per service (least privilege) worth the extra setup?',
      options: [
        'It makes queries faster',
        'A leaked credential only exposes what that one service could do, and audit logs show which service it was',
        'Go\'s database/sql requires it for connection pooling',
        'It removes the need to rotate credentials',
      ],
      answer: 1,
      explanation: "Least privilege limits blast radius and improves attribution. It doesn't replace rotation, and it has nothing to do with performance or `database/sql`.",
    },
  ],
  exercises: [
    {
      id: 'l7-secrets-ex1',
      title: 'Plug every leak in Secret',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "This `Secret` type only implements `String`. That covers `%v` and `%s`, but `%#v` still prints the plaintext field, and `encoding/json` and slog's `JSONHandler` silently encode it as `{}` (hidden, but indistinguishable from an empty value). Make it redact itself explicitly on **every** path: `%v`, `%+v`, `%s`, `%#v`, `json.Marshal` and a slog `JSONHandler`.",
        "Requirements: `%#v` of a `Secret` prints `Secret([REDACTED])`; JSON encodes it as the string `\"[REDACTED]\"`; slog logs the string `[REDACTED]`; `Reveal()` still returns the plaintext.",
      ),
      starter: `package main

import (
	"fmt"
)

type Secret struct{ value string }

func NewSecret(v string) Secret { return Secret{value: v} }

func (s Secret) Reveal() string { return s.value }

func (Secret) String() string { return "[REDACTED]" }

// TODO: add GoString, LogValue and MarshalJSON.

type Config struct {
	User string
	Pass Secret
}

func main() {
	cfg := Config{User: "app", Pass: NewSecret("hunter2")}
	fmt.Printf("%v\\n%#v\\n", cfg, cfg)
}`,
      solution: `package main

import (
	"fmt"
	"log/slog"
)

type Secret struct{ value string }

func NewSecret(v string) Secret { return Secret{value: v} }

func (s Secret) Reveal() string { return s.value }

func (Secret) String() string               { return "[REDACTED]" }
func (Secret) GoString() string             { return "Secret([REDACTED])" }
func (Secret) LogValue() slog.Value         { return slog.StringValue("[REDACTED]") }
func (Secret) MarshalJSON() ([]byte, error) { return []byte(\`"[REDACTED]"\`), nil }

type Config struct {
	User string
	Pass Secret
}

func main() {
	cfg := Config{User: "app", Pass: NewSecret("hunter2")}
	fmt.Printf("%v\\n%#v\\n", cfg, cfg)
}`,
      hints: [
        "`%#v` calls `GoString() string` (the `fmt.GoStringer` interface).",
        "slog uses `LogValue() slog.Value`; return `slog.StringValue(\"[REDACTED]\")`. JSON uses `MarshalJSON() ([]byte, error)`; the bytes must be valid JSON, so include the quotes.",
        "Use value receivers so both `Secret` and `*Secret` redact.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

func TestSecretNeverLeaks(t *testing.T) {
	s := NewSecret("hunter2")
	cfg := Config{User: "app", Pass: s}
	p := &cfg
	outs := map[string]string{
		"%v":     fmt.Sprintf("%v", cfg),
		"%+v":    fmt.Sprintf("%+v", cfg),
		"%s":     fmt.Sprintf("%s", s),
		"%#v":    fmt.Sprintf("%#v", cfg),
		"ptr %v": fmt.Sprintf("%v", p),
	}
	b, err := json.Marshal(cfg)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	outs["json"] = string(b)
	var buf bytes.Buffer
	slog.New(slog.NewJSONHandler(&buf, nil)).Info("x", "secret", s, "cfg", cfg)
	outs["slog"] = buf.String()
	for name, out := range outs {
		if strings.Contains(out, "hunter2") {
			t.Errorf("%s leaks the secret: %s", name, out)
		}
	}
	if got := fmt.Sprintf("%#v", s); got != "Secret([REDACTED])" {
		t.Errorf("%%#v = %q, want %q", got, "Secret([REDACTED])")
	}
	if string(b) != \`{"User":"app","Pass":"[REDACTED]"}\` {
		t.Errorf("json = %s", b)
	}
	if !strings.Contains(buf.String(), \`"secret":"[REDACTED]"\`) {
		t.Errorf("slog output should contain \\"secret\\":\\"[REDACTED]\\", got %s", buf.String())
	}
	if s.Reveal() != "hunter2" {
		t.Error("Reveal must return the plaintext")
	}
}`,
      },
      expectedOutputDescription: '`TestSecretNeverLeaks` passes.',
    },
  ],
  summary: [
    'Secrets belong only in the running process and the issuing system: never in git, images, CI logs or app logs.',
    'Environment variables are simple but static and easily dumped; mounted files and secret managers support rotation.',
    'fmt, encoding/json and log/slog each have their own hook: String, GoString, MarshalJSON, LogValue. A Secret type needs all four.',
    'Rotation needs an overlap window and code that re-reads the current value; atomic.Pointer is a simple holder.',
    'Least-privilege, per-service credentials limit the blast radius of the leak you should assume will happen.',
  ],
  furtherReading: [
    { title: 'log/slog: LogValuer', url: 'https://pkg.go.dev/log/slog#LogValuer', kind: 'package' },
    { title: 'fmt package documentation (Stringer, GoStringer and verbs)', url: 'https://pkg.go.dev/fmt', kind: 'package' },
    { title: 'Kubernetes: Secrets', url: 'https://kubernetes.io/docs/concepts/configuration/secret/', kind: 'official' },
    { title: 'OWASP Secrets Management Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html', kind: 'official' },
    { title: 'The Twelve-Factor App: Config', url: 'https://12factor.net/config', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'Assume every secret will leak eventually, and design so the leak is small, short-lived and noticed. Keep it in as few places as possible (the issuer and the running process), make your types refuse to print it, give each service its own narrow credential, and make rotation routine.',
    questions: [
      'Where does this secret exist right now: git history, image layers, CI logs, env dumps, error messages?',
      'If it leaked today, what could someone do with it, and how fast could we rotate it?',
      'Does every printing path (`%v`, `%#v`, JSON, slog) go through a redacting type?',
      'Can the service pick up a new value without a restart?',
      'Does each service have its own credential with only the permissions it needs?',
    ],
    approach: [
      'Load secrets at run time from mounted files or a secret manager, never at build time.',
      'Wrap them in a `Secret` type that implements `String`, `GoString`, `MarshalJSON` and `LogValue`.',
      'Hold the current value in an `atomic.Pointer` and reload it on file change or on a timer.',
      'Rotate with an overlap window: issue the new value, make readers accept it, switch, then revoke the old one.',
      'Add secret scanning to CI and to pre-commit hooks.',
    ],
    rulesOfThumb: [
      'If a secret was ever committed, rotate it; rewriting the history is not enough.',
      'Prefer files over env vars: env vars are inherited by child processes and often appear in crash reports and debug pages.',
      'One credential per service per environment, so a leak points to its source and its blast radius is one service.',
    ],
    misconceptions: [
      {
        myth: 'Environment variables are a secure place for secrets.',
        reality: 'They are convenient but static, inherited by child processes and easy to dump. Acceptable, but not secure by themselves.',
      },
      {
        myth: 'Implementing `String()` keeps a secret out of all output.',
        reality: '`%#v` uses `GoString`, `encoding/json` ignores `String`, and slog has its own `LogValue` hook; each output path needs its own method.',
      },
    ],
    models: ['think-like-an-attacker', 'blast-radius'],
  },
}
