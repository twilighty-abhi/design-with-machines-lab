import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-env-vars',
  moduleId: 'l5-m29-env-vars',
  title: 'Configuration from environment variables',
  minutes: 10,
  glossary: ['sd-twelve-factor', 'strconv', 'sd-k8s-secret', 'sd-secrets-management'],
  objectives: [
    'Choose between os.Getenv and os.LookupEnv, and know when "empty" differs from "unset"',
    'Parse typed values with strconv and time.ParseDuration, reporting errors that name the variable',
    'Make env loading testable by passing a lookup function (or using t.Setenv)',
    'Keep secrets out of logs and fmt output with a redacting type',
  ],
  skills: ['backend', 'production', 'security'],
  intro: md(
    "Containers, Kubernetes, systemd and every platform-as-a-service hand configuration to processes through **environment variables**. The Twelve-Factor App methodology made this the default: the same build artifact runs in staging and production, and only the environment differs. Secrets often arrive the same way, injected by the orchestrator from a secret store.",
    "Environment variables are untyped strings in a global, process-wide map. The work in Go is turning that map into the typed, validated `Config` from the previous lesson, with three traps to avoid: confusing *empty* with *unset*, losing parse errors, and printing secrets into logs.",
  ),
  analogy: md(
    "The environment is the sticky notes the operator leaves on the machine before starting your program. A missing note and a blank note mean different things (\"use the default\" versus \"deliberately nothing\"). Your loader reads the notes once, copies them into a proper form, and never pins the one labelled PASSWORD to the public notice board (the logs).",
  ),
  internals: md(
    "### Getenv vs LookupEnv",
    "`os.Getenv(\"X\")` returns the value, or `\"\"` if `X` is not set, so you cannot tell an empty value from a missing one. `os.LookupEnv(\"X\")` returns `(value, ok)`; `ok` is false only when the variable is absent. Use `LookupEnv` whenever empty is a meaningful value (an empty feature list, an empty path prefix) or when you want \"unset\" to mean \"use the default\".",
    "### Parsing",
    "Everything is a string. Use `strconv.Atoi` / `ParseInt` for integers, `strconv.ParseBool` for booleans (it accepts `1, t, T, TRUE, true, True` and the false equivalents, and nothing else, so `yes` is an error), `time.ParseDuration` for durations (`\"30s\"`, `\"1m30s\"`; a bare `\"30\"` is an error: missing unit), and `strings.Split` for lists. Wrap each error with the variable's name; `strconv.Atoi: parsing \"http\": invalid syntax` alone doesn't say which of thirty variables was wrong.",
    "### Testability",
    "`os.Setenv` changes global process state, which leaks between tests and breaks `t.Parallel`. Two clean options:",
    "- Accept a lookup function with the same signature as `os.LookupEnv`: `func FromEnv(lookup func(string) (string, bool))`. Production passes `os.LookupEnv`; tests pass a closure over a map.\n- In tests that must use the real environment, `t.Setenv(\"KEY\", \"v\")` sets it and restores the old value when the test ends (and refuses to run in parallel tests).",
    "### Secrets hygiene",
    "Secrets leak through innocent code: `log.Printf(\"config: %+v\", cfg)`, an error message that includes a DSN, a panic dump. Give secrets their own type whose `String`, `GoString` (for `%#v`) and `LogValue` (for `log/slog`) methods return a placeholder, and expose the real value only through an explicit method (`Reveal()`), so every use is deliberate and greppable.",
    fence(`type Secret string

func (Secret) String() string       { return "[REDACTED]" }
func (Secret) GoString() string     { return "[REDACTED]" }
func (Secret) LogValue() slog.Value { return slog.StringValue("[REDACTED]") }
func (s Secret) Reveal() string     { return string(s) }`),
    "`fmt` calls `String` on any value (including struct fields) that implements `fmt.Stringer` for `%v`, `%+v` and `%s`, and `GoString` for `%#v`; `slog` resolves `LogValuer`s before writing. Note that `string(secret)` or `%q` of `Reveal()` bypass all of this, so review those uses.",
  ),
  deepDive: md(
    "### Libraries",
    "`github.com/caarlos0/env/v11` fills a struct from struct tags, handling defaults, required variables and types:",
    fence(`type Config struct {
	Port       int           \`env:"PORT" envDefault:"8080"\`
	DBPassword string        \`env:"DB_PASSWORD,required"\`
	Timeout    time.Duration \`env:"TIMEOUT" envDefault:"5s"\`
	Features   []string      \`env:"FEATURES" envSeparator:","\`
}

cfg, err := env.ParseAs[Config]()`),
    "It removes boilerplate once you have many variables; the hand-written version in this lesson is a few dozen lines and has no dependency. Either way, still run your own `Validate` for cross-field rules.",
    "### .env files",
    "Tools such as `github.com/joho/godotenv` load a `.env` file into the environment for local development. Keep that call out of production code paths (or behind a dev-only flag), never commit `.env` files with real secrets, and commit a `.env.example` listing the variables instead.",
    "### Prefixes and listing",
    "Prefix variables per service (`BILLING_DB_URL`) to avoid collisions in shared environments. `os.Environ()` returns all variables as `KEY=value` strings; it's useful for debugging, which is exactly why it must never be logged wholesale.",
    "### The environment is read once",
    "Read the environment into `Config` at startup and pass the struct around. Calling `os.Getenv` deep inside handlers spreads configuration everywhere and makes behavior depend on when a variable was read.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

// Secret is a string that refuses to print itself.
type Secret string

func (Secret) String() string       { return "[REDACTED]" }
func (Secret) GoString() string     { return "[REDACTED]" }
func (Secret) LogValue() slog.Value { return slog.StringValue("[REDACTED]") }
func (s Secret) Reveal() string     { return string(s) }

type Config struct {
	Port       int
	Env        string
	DBPassword Secret
	Timeout    time.Duration
	Features   []string
}

// FromEnv reads configuration through lookup (os.LookupEnv in production,
// a map in tests), so it never depends on the real process environment.
func FromEnv(lookup func(string) (string, bool)) (Config, error) {
	cfg := Config{Port: 8080, Env: "dev", Timeout: 5 * time.Second, Features: []string{"search"}}
	var errs []error

	if v, ok := lookup("PORT"); ok {
		n, err := strconv.Atoi(v)
		if err != nil {
			errs = append(errs, fmt.Errorf("PORT: %w", err))
		}
		cfg.Port = n
	}
	if v, ok := lookup("APP_ENV"); ok {
		cfg.Env = v
	}
	if v, ok := lookup("DB_PASSWORD"); ok && v != "" {
		cfg.DBPassword = Secret(v)
	} else {
		errs = append(errs, errors.New("DB_PASSWORD is required"))
	}
	if v, ok := lookup("TIMEOUT"); ok {
		d, err := time.ParseDuration(v)
		if err != nil {
			errs = append(errs, fmt.Errorf("TIMEOUT: %w", err))
		}
		cfg.Timeout = d
	}
	if v, ok := lookup("FEATURES"); ok { // set but empty means "no features"
		cfg.Features = nil
		for f := range strings.SplitSeq(v, ",") {
			if f = strings.TrimSpace(f); f != "" {
				cfg.Features = append(cfg.Features, f)
			}
		}
	}
	if err := errors.Join(errs...); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func main() {
	// The sandbox starts with an empty environment, so set a few variables.
	os.Setenv("PORT", "9090")
	os.Setenv("DB_PASSWORD", "hunter2")
	os.Setenv("FEATURES", "")

	v, ok := os.LookupEnv("FEATURES")
	fmt.Printf("FEATURES: Getenv=%q LookupEnv=%q,%v\\n", os.Getenv("FEATURES"), v, ok)
	v, ok = os.LookupEnv("TIMEOUT")
	fmt.Printf("TIMEOUT:  Getenv=%q LookupEnv=%q,%v\\n", os.Getenv("TIMEOUT"), v, ok)

	cfg, err := FromEnv(os.LookupEnv)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Printf("%+v\\n", cfg)

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{} // drop the timestamp to keep output stable
			}
			return a
		},
	}))
	logger.Info("config loaded", "port", cfg.Port, "db_password", cfg.DBPassword)

	bad := map[string]string{"PORT": "http", "TIMEOUT": "10"}
	_, err = FromEnv(func(k string) (string, bool) { v, ok := bad[k]; return v, ok })
	fmt.Println(err)
}`,
    expectedOutput: `FEATURES: Getenv="" LookupEnv="",true
TIMEOUT:  Getenv="" LookupEnv="",false
{Port:9090 Env:dev DBPassword:[REDACTED] Timeout:5s Features:[]}
level=INFO msg="config loaded" port=9090 db_password=[REDACTED]
PORT: strconv.Atoi: parsing "http": invalid syntax
DB_PASSWORD is required
TIMEOUT: time: missing unit in duration "10"`,
  },
  walkthrough: [
    { lines: [13, 19], text: "`Secret` redacts itself for `fmt` (`String`, `GoString`) and for `log/slog` (`LogValue`). Getting the real value requires calling `Reveal`, which is easy to find in code review." },
    { lines: [29, 41], text: "`FromEnv` takes a lookup function instead of reading the environment itself. Defaults are set first; each variable that is present overrides one, and parse errors are collected with the variable name." },
    { lines: [45, 49], text: "A required secret: missing *or* empty is an error, so a blank `DB_PASSWORD=` in a manifest is caught at startup." },
    { lines: [57, 63], text: "`LookupEnv` matters here: `FEATURES` unset keeps the default `[search]`, but `FEATURES=\"\"` deliberately means no features. `os.Getenv` could not tell those apart." },
    { lines: [72, 80], text: "The sandbox starts with an empty environment, so the program sets a few variables. Both functions return `\"\"` for `FEATURES` and `TIMEOUT`; only `LookupEnv`'s `ok` shows that one is set and the other is not." },
    { lines: [82, 97], text: "Production passes `os.LookupEnv` directly (its signature matches). Printing the config with `%+v` and logging it with `slog` both show `[REDACTED]`. The handler's `ReplaceAttr` only drops the timestamp so the output is stable." },
    { lines: [99, 101], text: "Tests pass a map-backed lookup instead. All three problems are reported together, each naming its variable." },
  ],
  mistakes: [
    {
      title: 'Using Getenv when empty and unset mean different things',
      wrong: `prefix := os.Getenv("PATH_PREFIX")
if prefix == "" {
	prefix = "/api" // an operator who set PATH_PREFIX="" to mean "no prefix" is ignored
}`,
      right: `prefix, ok := os.LookupEnv("PATH_PREFIX")
if !ok {
	prefix = "/api"
}`,
      explanation: "`Getenv` collapses \"not set\" and \"set to empty\" into the same `\"\"`. Use `LookupEnv` when an empty value is legitimate.",
    },
    {
      title: 'Ignoring parse errors',
      wrong: `n, _ := strconv.Atoi(os.Getenv("MAX_CONNS")) // "lots" silently becomes 0`,
      right: `n, err := strconv.Atoi(v)
if err != nil {
	return Config{}, fmt.Errorf("MAX_CONNS: %w", err)
}`,
      explanation: "A typo turns into a zero value, which often means \"unlimited\" or \"disabled\" somewhere downstream. Fail at startup with an error that names the variable.",
    },
    {
      title: 'Logging the whole config',
      wrong: `type Config struct {
	DBURL string // "postgres://app:s3cret@db/app"
}
log.Printf("starting with %+v", cfg)`,
      right: `type Config struct {
	DBURL Secret
}
log.Printf("starting with %+v", cfg) // DBURL:[REDACTED]`,
      explanation: "Logs are shipped to aggregators, copied into tickets and kept for months. A secret in a log is a leaked secret. Redacting types make the safe thing the default.",
    },
  ],
  bestPractices: [
    "Read the environment once at startup into a typed `Config`; don't call `os.Getenv` from handlers.",
    "Use `os.LookupEnv` when unset should mean \"default\" and empty is meaningful.",
    "Wrap every parse error with the variable name, and collect all problems before failing.",
    "Accept a `func(string) (string, bool)` lookup (or use `t.Setenv`) so tests don't mutate global state.",
    "Give secrets a redacting type (`String`, `GoString`, `LogValue`) and never log `os.Environ()` or whole configs with raw secrets.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print? (The sandbox environment starts empty.)',
      code: `package main

import (
	"fmt"
	"os"
)

func main() {
	os.Setenv("A", "")
	a, okA := os.LookupEnv("A")
	b, okB := os.LookupEnv("B")
	fmt.Printf("%q %v %q %v\\n", a, okA, b, okB)
	fmt.Println(os.Getenv("A") == os.Getenv("B"))
}`,
      answer: `"" true "" false
true`,
      explanation: "Both values are empty strings, but only `LookupEnv`'s second result reveals that `A` is set and `B` is not. `Getenv` cannot tell them apart.",
    },
    {
      kind: 'predict',
      prompt: 'Which of these strings parse? What is printed?',
      code: `package main

import (
	"fmt"
	"strconv"
	"time"
)

func main() {
	for _, s := range []string{"true", "1", "yes"} {
		_, err := strconv.ParseBool(s)
		fmt.Print(err == nil, " ")
	}
	fmt.Println()
	for _, s := range []string{"30s", "1m30s", "30"} {
		d, err := time.ParseDuration(s)
		fmt.Print(d, " ", err == nil, " ")
	}
	fmt.Println()
}`,
      answer: `true true false
30s true 1m30s true 0s false`,
      explanation: "`ParseBool` accepts `1`/`t`/`true` (and capitalized forms) but not `yes`. `ParseDuration` requires a unit, so a bare `30` fails, which is exactly the error you want reported at startup.",
    },
    {
      kind: 'mcq',
      prompt: 'Which method makes `fmt.Sprintf("%#v", cfg)` redact a `Secret` field?',
      options: ['`String() string`', '`GoString() string`', '`LogValue() slog.Value`', '`Error() string`'],
      answer: 1,
      explanation: "`%#v` uses the `fmt.GoStringer` interface. `String` covers `%v`/`%+v`/`%s`, and `LogValue` covers `log/slog`; a redacting type should implement all three.",
    },
  ],
  exercises: [
    {
      id: 'l5-env-vars-ex1',
      title: 'Typed config from a lookup function',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish `Load(lookup)`, where `lookup` behaves like `os.LookupEnv`. Defaults are already set. Handle:",
        "- `LISTEN_ADDR`: a string (done in the starter).\n- `MAX_CONNS`: an int that must be positive.\n- `DEBUG`: a bool parsed with `strconv.ParseBool`.\n- `API_KEY`: required and non-empty, stored as a `Secret`.\n- `REQUEST_TIMEOUT`: a `time.Duration`.",
        "Every problem must be reported (joined) and mention its variable name; on error return the zero `Config`. The tests use a map-backed lookup, plus one test with `t.Setenv` and the real `os.LookupEnv`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

type Secret string

func (Secret) String() string   { return "[REDACTED]" }
func (Secret) GoString() string { return "[REDACTED]" }

type Config struct {
	ListenAddr     string
	MaxConns       int
	Debug          bool
	APIKey         Secret
	RequestTimeout time.Duration
}

// Load reads the configuration through lookup, which behaves like os.LookupEnv.
func Load(lookup func(string) (string, bool)) (Config, error) {
	cfg := Config{ListenAddr: ":8080", MaxConns: 10, RequestTimeout: 3 * time.Second}
	var errs []error

	if v, ok := lookup("LISTEN_ADDR"); ok {
		cfg.ListenAddr = v
	}
	// TODO: MAX_CONNS (a positive int, strconv.Atoi), DEBUG (strconv.ParseBool),
	// API_KEY (required and non-empty) and REQUEST_TIMEOUT (time.ParseDuration).
	// Append one error per problem, naming the variable.

	if err := errors.Join(errs...); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func main() {
	env := map[string]string{"API_KEY": "sk-live-123", "DEBUG": "true"}
	cfg, err := Load(func(k string) (string, bool) {
		v, ok := env[k]
		return v, ok
	})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"time"
)

type Secret string

func (Secret) String() string   { return "[REDACTED]" }
func (Secret) GoString() string { return "[REDACTED]" }

type Config struct {
	ListenAddr     string
	MaxConns       int
	Debug          bool
	APIKey         Secret
	RequestTimeout time.Duration
}

// Load reads the configuration through lookup, which behaves like os.LookupEnv.
func Load(lookup func(string) (string, bool)) (Config, error) {
	cfg := Config{ListenAddr: ":8080", MaxConns: 10, RequestTimeout: 3 * time.Second}
	var errs []error

	if v, ok := lookup("LISTEN_ADDR"); ok {
		cfg.ListenAddr = v
	}
	if v, ok := lookup("MAX_CONNS"); ok {
		n, err := strconv.Atoi(v)
		switch {
		case err != nil:
			errs = append(errs, fmt.Errorf("MAX_CONNS: %w", err))
		case n <= 0:
			errs = append(errs, fmt.Errorf("MAX_CONNS: must be positive, got %d", n))
		}
		cfg.MaxConns = n
	}
	if v, ok := lookup("DEBUG"); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			errs = append(errs, fmt.Errorf("DEBUG: %w", err))
		}
		cfg.Debug = b
	}
	if v, ok := lookup("API_KEY"); ok && v != "" {
		cfg.APIKey = Secret(v)
	} else {
		errs = append(errs, errors.New("API_KEY is required"))
	}
	if v, ok := lookup("REQUEST_TIMEOUT"); ok {
		d, err := time.ParseDuration(v)
		if err != nil {
			errs = append(errs, fmt.Errorf("REQUEST_TIMEOUT: %w", err))
		}
		cfg.RequestTimeout = d
	}

	if err := errors.Join(errs...); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func main() {
	env := map[string]string{"API_KEY": "sk-live-123", "DEBUG": "true"}
	cfg, err := Load(func(k string) (string, bool) {
		v, ok := env[k]
		return v, ok
	})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      hints: [
        "Follow the `LISTEN_ADDR` pattern: `if v, ok := lookup(\"MAX_CONNS\"); ok { ... }` so unset variables keep their defaults.",
        "Wrap parse errors with the name: `fmt.Errorf(\"MAX_CONNS: %w\", err)`. You'll need to import `strconv`.",
        "For the key: `if v, ok := lookup(\"API_KEY\"); ok && v != \"\" { cfg.APIKey = Secret(v) } else { errs = append(...) }`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func env(m map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) {
		v, ok := m[k]
		return v, ok
	}
}

func TestDefaults(t *testing.T) {
	cfg, err := Load(env(map[string]string{"API_KEY": "k"}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Config{ListenAddr: ":8080", MaxConns: 10, APIKey: "k", RequestTimeout: 3 * time.Second}
	if cfg != want {
		t.Fatalf("got %#v\\nwant %#v", cfg, want)
	}
}

func TestAllSet(t *testing.T) {
	cfg, err := Load(env(map[string]string{
		"LISTEN_ADDR":     ":9000",
		"MAX_CONNS":       "50",
		"DEBUG":           "true",
		"API_KEY":         "sk-123",
		"REQUEST_TIMEOUT": "750ms",
	}))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Config{ListenAddr: ":9000", MaxConns: 50, Debug: true, APIKey: "sk-123", RequestTimeout: 750 * time.Millisecond}
	if cfg != want {
		t.Fatalf("got %+v, want %+v", cfg, want)
	}
}

func TestErrorsNameTheVariable(t *testing.T) {
	_, err := Load(env(map[string]string{
		"MAX_CONNS":       "lots",
		"DEBUG":           "yes please",
		"REQUEST_TIMEOUT": "5",
	}))
	if err == nil {
		t.Fatal("want an error")
	}
	for _, name := range []string{"MAX_CONNS", "DEBUG", "API_KEY", "REQUEST_TIMEOUT"} {
		if !strings.Contains(err.Error(), name) {
			t.Errorf("error does not mention %s:\\n%v", name, err)
		}
	}
}

func TestRejectsNonPositiveMaxConns(t *testing.T) {
	if _, err := Load(env(map[string]string{"API_KEY": "k", "MAX_CONNS": "0"})); err == nil {
		t.Fatal("MAX_CONNS=0 must be rejected")
	}
}

func TestEmptyAPIKeyIsMissing(t *testing.T) {
	if _, err := Load(env(map[string]string{"API_KEY": ""})); err == nil {
		t.Fatal("an empty API_KEY must be treated as missing")
	}
}

func TestSecretNeverPrinted(t *testing.T) {
	cfg, err := Load(env(map[string]string{"API_KEY": "sk-live-123"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.APIKey != "sk-live-123" {
		t.Fatalf("APIKey = %q, want the real value stored", string(cfg.APIKey))
	}
	for _, verb := range []string{"%v", "%+v", "%#v", "%s"} {
		if out := fmt.Sprintf(verb, cfg); strings.Contains(out, "sk-live") {
			t.Errorf("fmt %s leaks the key: %s", verb, out)
		}
	}
}

func TestWithRealEnvironment(t *testing.T) {
	t.Setenv("API_KEY", "from-env")
	t.Setenv("MAX_CONNS", "7")
	cfg, err := Load(os.LookupEnv)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxConns != 7 || cfg.APIKey != "from-env" {
		t.Fatalf("got %+v from the real environment", cfg)
	}
}` },
      expectedOutputDescription: 'All seven tests pass, including the redaction check and the real-environment test.',
    },
  ],
  summary: [
    'The environment is a string map; read it once at startup into a typed Config.',
    'os.LookupEnv distinguishes unset from empty; os.Getenv does not.',
    'Parse with strconv and time.ParseDuration, and name the variable in every error.',
    'Pass a lookup function (or use t.Setenv) to keep tests free of global state.',
    'Wrap secrets in a type that redacts itself for fmt and slog.',
  ],
  furtherReading: [
    { title: 'os.LookupEnv', url: 'https://pkg.go.dev/os#LookupEnv', kind: 'package' },
    { title: 'The Twelve-Factor App: Config', url: 'https://12factor.net/config', kind: 'official' },
    { title: 'log/slog: LogValuer', url: 'https://pkg.go.dev/log/slog#LogValuer', kind: 'package' },
    { title: 'github.com/caarlos0/env', url: 'https://github.com/caarlos0/env', kind: 'repo' },
  ],
  thinking: {
    model: 'The environment is a flat map of strings handed to your process by someone else. Every read is a parse of untrusted text, and "not set" is a different answer from "set to empty".',
    questions: [
      'Does an empty value mean "use the default" or "deliberately blank" for this variable?',
      'What type is this really (duration, int, bool, URL), and what does the error say when parsing fails?',
      'Is this a secret, and could it end up in a log line, a panic message or a %v print of the config?',
      'Can a test supply its own environment without changing the process\'s real one?',
    ],
    approach: [
      'Read through an injected lookup function (os.LookupEnv in main, a map in tests) instead of calling os.Getenv everywhere.',
      'Use LookupEnv when unset and empty must be told apart; fall back to the default only when the variable is truly unset.',
      'Parse with strconv and time.ParseDuration, and wrap every error with the variable name and the bad value (unless it is a secret).',
      'Wrap secrets in a type whose String and LogValue methods return a redacted placeholder.',
    ],
    rulesOfThumb: [
      'Prefix your variables (APP_DB_URL) so they do not collide with the platform\'s own.',
      'Durations should carry units ("30s"), not bare numbers whose unit lives in someone\'s memory.',
      't.Setenv is fine for a few tests but cannot be used with t.Parallel; a lookup function scales better.',
      'Environment variables are visible to child processes and often to anyone who can inspect the process; for high-value secrets prefer mounted files or a secrets manager.',
    ],
    misconceptions: [
      { myth: 'If a variable fails to parse, falling back to the default is the friendly thing to do.', reality: 'It hides a typo until production behaves strangely; failing at start-up with the variable\'s name is kinder to the operator.' },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker'],
  },
}
