import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

const traceCode = `package main

import (
	"flag"
	"fmt"
	"time"
)

type Config struct {
	Addr    string
	Timeout time.Duration
}

func Load(args []string) (Config, error) {
	cfg := Config{Addr: ":8080", Timeout: 5 * time.Second}
	fs := flag.NewFlagSet("api", flag.ContinueOnError)
	fs.StringVar(&cfg.Addr, "addr", cfg.Addr, "listen address")
	fs.DurationVar(&cfg.Timeout, "timeout", cfg.Timeout, "request timeout")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func main() {
	cfg, err := Load([]string{"-timeout=2s"})
	fmt.Println(cfg.Addr, cfg.Timeout, err)
}`

const loadFrame = (cfg: string, changed = false, extra: { name: string; type: string; value: string; pointsTo?: string; changed?: boolean }[] = []) => ({
  func: 'Load',
  vars: [
    { name: 'args', type: '[]string', value: '[-timeout=2s]' },
    { name: 'cfg', type: 'Config', value: cfg, addr: '0xc000010030', changed },
    ...extra,
  ],
})

const fsVar = { name: 'fs', type: '*flag.FlagSet', value: '0xc000076000', pointsTo: 'fs' }

const fsHeap = (formal: string, changed = false) => [
  {
    id: 'fs',
    label: 'flag.FlagSet',
    fields: [
      { name: 'name', type: 'string', value: '"api"' },
      { name: 'errorHandling', type: 'flag.ErrorHandling', value: 'ContinueOnError' },
      { name: 'formal', type: 'map[string]*flag.Flag', value: formal, changed },
    ],
  },
]

export const lesson: Lesson = {
  id: 'l5-configuration',
  moduleId: 'l5-m28-configuration',
  title: 'Configuration done right',
  minutes: 12,
  glossary: ['sd-twelve-factor', 'time-duration', 'functional-options'],
  objectives: [
    'Gather every setting into one Config struct with explicit defaults',
    'Parse command-line flags with a flag.FlagSet so loading is testable',
    'Validate all settings at startup and fail fast with every problem listed',
    'Pass configuration explicitly to the components that need it instead of reading globals',
  ],
  skills: ['backend', 'production'],
  intro: md(
    "Every service has settings: the listen address, the database URL, timeouts, limits, feature switches. Scattered `os.Getenv` and package-level `flag.String` calls across the codebase make it impossible to answer \"what can I configure, and what is it set to?\" and they turn tests into a game of global state.",
    "The pattern Go services converge on is simple: **one `Config` struct**, filled in by **one `Load` function** at startup from defaults, then flags (and environment variables, next lesson), **validated** before anything starts, and then **passed explicitly** to the server, the database pool and the workers. A typo in a setting stops the process at boot with a clear message, rather than surfacing as a mysterious failure at 3 a.m.",
  ),
  analogy: md(
    "A pre-flight checklist. The pilot gathers every setting in one place (fuel, flaps, altimeter), checks each against its allowed range before the engines start, and lists everything wrong in one go, rather than discovering at cruising altitude that the altimeter was never set. Each crew member then receives exactly the part of the checklist they are responsible for.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Defaults, then flags, written through pointers',
        code: traceCode,
        steps: [
          { line: 26, note: '`main` calls `Load` with the command-line arguments (here a literal slice, so it is testable).', frames: [{ func: 'main', vars: [] }, { func: 'Load', vars: [{ name: 'args', type: '[]string', value: '[-timeout=2s]', changed: true }] }] },
          { line: 15, note: 'Defaults first: `cfg` starts fully populated, so every setting has a value even if no flag is given.', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:5s}', true)] },
          { line: 16, note: 'A private `FlagSet` instead of the global `flag.CommandLine`: `ContinueOnError` makes `Parse` return errors instead of calling `os.Exit`.', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:5s}', false, [{ ...fsVar, changed: true }])], heap: fsHeap('map[]', true) },
          { line: 17, note: '`StringVar` registers `-addr` with a pointer to `cfg.Addr` and uses the current value as the default shown in `-h`.', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:5s}', false, [fsVar])], heap: fsHeap('map[addr:→&cfg.Addr]', true) },
          { line: 18, note: '`DurationVar` registers `-timeout`, pointing at `cfg.Timeout`. Nothing is parsed yet.', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:5s}', false, [fsVar])], heap: fsHeap('map[addr:→&cfg.Addr timeout:→&cfg.Timeout]', true) },
          { line: 19, note: '`Parse` reads `-timeout=2s`, parses it with `time.ParseDuration` and writes **through the pointer** into `cfg.Timeout`. `-addr` was not given, so `cfg.Addr` keeps its default.', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:2s}', true, [fsVar, { name: 'err', type: 'error', value: '<nil>' }])], heap: fsHeap('map[addr:→&cfg.Addr timeout:→&cfg.Timeout]') },
          { line: 22, note: '`Load` returns a copy of `cfg`. (The full version validates here before returning.)', frames: [{ func: 'main', vars: [] }, loadFrame('{Addr::8080 Timeout:2s}', false, [fsVar])], heap: fsHeap('map[addr:→&cfg.Addr timeout:→&cfg.Timeout]') },
          { line: 27, note: '`main` holds the result and would now pass `cfg` explicitly to the server. The `FlagSet` is garbage.', frames: [{ func: 'main', vars: [{ name: 'cfg', type: 'Config', value: '{Addr::8080 Timeout:2s}', changed: true }, { name: 'err', type: 'error', value: '<nil>', changed: true }] }], heap: [{ id: 'fs', label: 'flag.FlagSet', fields: [{ name: 'name', type: 'string', value: '"api"' }], reachable: false }], output: ':8080 2s <nil>\n' },
        ],
      },
    },
    caption: md(
      "Step through loading: defaults are written first, each flag is registered with a **pointer** to its field in `cfg`, and `Parse` writes only the flags that were given. Addresses are illustrative, and whether `cfg` lives on the stack or the heap is up to escape analysis (here it escapes, since its fields' addresses are stored in the FlagSet).",
    ),
  },
  internals: md(
    "### The flag package",
    "`flag.NewFlagSet(name, flag.ContinueOnError)` creates an independent set of flags. `fs.StringVar(&cfg.Addr, \"addr\", cfg.Addr, \"usage\")` binds a flag to a field; `IntVar`, `Int64Var`, `BoolVar`, `DurationVar` (parsed with `time.ParseDuration`) and `Float64Var` cover common types, and `fs.Func` or a type implementing `flag.Value` handles anything else. `fs.Parse(args)` stops at the first non-flag argument; `fs.Args()` returns the rest. Both `-flag=value` and `-flag value` work (booleans need `-flag=false` to be turned off).",
    "The package-level functions (`flag.String`, `flag.Parse`) use the global `flag.CommandLine`, which uses `ExitOnError`: a bad flag prints usage and calls `os.Exit(2)`. That's fine in `main`, but untestable inside a `Load` function, hence a private `FlagSet` with `ContinueOnError`, and `Load(os.Args[1:])` from `main`. With `ContinueOnError`, `-h` returns `flag.ErrHelp`.",
    "### Validate everything, report everything",
    "Check required values, ranges and cross-field rules (\"TLS key requires TLS cert\") in a `Validate` method. Collect problems into a slice and return `errors.Join(errs...)`, which returns nil for an empty list and otherwise an error whose message is the individual messages separated by newlines. One deploy attempt then shows every mistake instead of one per attempt.",
    "### Pass it explicitly",
    fence(`func main() {
	cfg, err := config.Load(os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	db, err := openDB(cfg.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{
		Addr:        cfg.Addr,
		Handler:     api.New(db, api.Options{MaxBodyBytes: cfg.MaxBodyBytes}),
		ReadTimeout: cfg.ReadTimeout,
	}
	log.Fatal(srv.ListenAndServe())
}`),
    "Components receive only what they need (an `api.Options`, a URL), not the whole `Config` and certainly not a global. Tests construct them with whatever values they like, and there is exactly one place that knows where settings come from.",
  ),
  deepDive: md(
    "### Precedence",
    "A common order is: **defaults < config file < environment < flags**, the most specific source winning. Implement it as successive layers over the same struct: start with defaults, decode the file into it (fields missing from the file keep their value), apply environment variables, then flags. Keep it boring; precedence surprises cause outages.",
    "### Config files",
    "For many settings or nested structure, a JSON file decoded with `encoding/json` into the same struct works with the standard library; call `dec.DisallowUnknownFields()` so typos in keys are errors rather than silently ignored. YAML and TOML need third-party modules.",
    "### Secrets",
    "Database passwords and API keys belong in a secret store or the environment, not in flags (visible in `ps` output to other users on the machine) or committed files. The next lesson covers reading them and keeping them out of logs.",
    "### Reloading",
    "Most settings should require a restart: it is simple and makes the running config easy to reason about. If something must change live (log level, feature flags), make that one value an `atomic.Value` or `atomic.Int64` and update it from a dedicated reload path.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"time"
)

// Config is everything the service needs to start, in one place.
type Config struct {
	Addr         string
	DatabaseURL  string
	ReadTimeout  time.Duration
	MaxBodyBytes int64
	Debug        bool
}

// Load starts from defaults, applies command-line flags, then validates.
func Load(args []string) (Config, error) {
	cfg := Config{
		Addr:         ":8080",
		ReadTimeout:  5 * time.Second,
		MaxBodyBytes: 1 << 20,
	}
	fs := flag.NewFlagSet("api", flag.ContinueOnError)
	fs.SetOutput(io.Discard) // the caller prints the error; keep usage noise out of this demo
	fs.StringVar(&cfg.Addr, "addr", cfg.Addr, "listen address")
	fs.StringVar(&cfg.DatabaseURL, "db", cfg.DatabaseURL, "PostgreSQL URL (required)")
	fs.DurationVar(&cfg.ReadTimeout, "read-timeout", cfg.ReadTimeout, "max time to read a request")
	fs.Int64Var(&cfg.MaxBodyBytes, "max-body", cfg.MaxBodyBytes, "max request body in bytes")
	fs.BoolVar(&cfg.Debug, "debug", cfg.Debug, "verbose logging")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, fmt.Errorf("invalid config:\\n%w", err)
	}
	return cfg, nil
}

// Validate reports every problem at once, not just the first.
func (c Config) Validate() error {
	var errs []error
	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("-db is required"))
	}
	if c.ReadTimeout <= 0 {
		errs = append(errs, fmt.Errorf("-read-timeout must be positive, got %v", c.ReadTimeout))
	}
	if c.MaxBodyBytes < 1024 {
		errs = append(errs, fmt.Errorf("-max-body must be at least 1024, got %d", c.MaxBodyBytes))
	}
	return errors.Join(errs...)
}

func main() {
	for _, args := range [][]string{
		{"-db", "postgres://localhost/app"},
		{"-db=postgres://db/app", "-addr=:9090", "-read-timeout=2s", "-debug"},
		{"-read-timeout=-1s", "-max-body=10"},
		{"-read-timeout=5"},
	} {
		cfg, err := Load(args)
		if err != nil {
			fmt.Println("error:", err)
			continue
		}
		fmt.Printf("%+v\\n", cfg)
	}
}`,
    expectedOutput: `{Addr::8080 DatabaseURL:postgres://localhost/app ReadTimeout:5s MaxBodyBytes:1048576 Debug:false}
{Addr::9090 DatabaseURL:postgres://db/app ReadTimeout:2s MaxBodyBytes:1048576 Debug:true}
error: invalid config:
-db is required
-read-timeout must be positive, got -1s
-max-body must be at least 1024, got 10
error: invalid value "5" for flag -read-timeout: parse error`,
  },
  walkthrough: [
    { lines: [11, 18], text: "Every setting in one struct, with Go types that carry meaning: `time.Duration` instead of \"seconds as int\", `int64` for byte counts." },
    { lines: [20, 26], text: "Defaults are ordinary Go values in one place. Reading this block tells you how the service behaves with no configuration at all." },
    { lines: [27, 36], text: "A private `FlagSet` with `ContinueOnError` returns errors instead of exiting, so `Load` is a pure function of its arguments and easy to test. Each flag is bound to its field, with the current default shown in `-h`." },
    { lines: [37, 40], text: "Validation runs after parsing. The error is wrapped with context, keeping the joined validation errors inspectable with `errors.Is` / `errors.As`." },
    { lines: [43, 56], text: "`Validate` collects every problem and returns `errors.Join(errs...)`, which is nil when the slice is empty and otherwise prints one problem per line." },
    { lines: [58, 72], text: "Four startups: defaults plus the required URL; overrides including a bare `-debug`; invalid values (all three problems reported together); and a duration without a unit, rejected by the flag parser itself." },
  ],
  mistakes: [
    {
      title: 'Global config read from everywhere',
      wrong: `var Cfg Config // set in main, read by every package

func (s *Store) Get(id int) (*User, error) {
	ctx, cancel := context.WithTimeout(context.Background(), Cfg.DBTimeout)
	...`,
      right: `type Store struct {
	db      *sql.DB
	timeout time.Duration
}

func NewStore(db *sql.DB, timeout time.Duration) *Store {
	return &Store{db: db, timeout: timeout}
}`,
      explanation: "A global hides dependencies, couples every package to one struct, and makes tests order-dependent (one test changes `Cfg`, another breaks). Pass the values a component needs to its constructor.",
    },
    {
      title: 'Validating lazily, at first use',
      wrong: `func (h *Handler) export(w http.ResponseWriter, r *http.Request) {
	if h.cfg.S3Bucket == "" {
		http.Error(w, "export not configured", http.StatusInternalServerError)
		return
	}
	...`,
      right: `// in Config.Validate, at startup:
if c.ExportEnabled && c.S3Bucket == "" {
	errs = append(errs, errors.New("-s3-bucket is required when -export is set"))
}`,
      explanation: "A misconfiguration discovered by the first user to click Export is an outage. Validating at startup makes the deploy fail instead, where the orchestrator keeps the previous version running.",
    },
    {
      title: 'Using the global flag set inside a library or Load function',
      wrong: `func Load() Config {
	addr := flag.String("addr", ":8080", "listen address") // panics "flag redefined" on a 2nd call
	flag.Parse()                                           // os.Exit(2) on a bad flag
	return Config{Addr: *addr}
}`,
      right: `func Load(args []string) (Config, error) {
	fs := flag.NewFlagSet("api", flag.ContinueOnError)
	...
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}
	...`,
      explanation: "The global `flag.CommandLine` exits the process on errors and panics with `flag redefined` if the same name is registered twice, which happens as soon as a second test calls `Load`. A local `FlagSet` with explicit `args` is reusable and testable.",
    },
  ],
  bestPractices: [
    "One `Config` struct, one `Load(args)` function, called once from `main`.",
    "Write defaults as Go values in one place; use `time.Duration` and other meaningful types.",
    "Use a private `flag.FlagSet` with `ContinueOnError` so loading is testable.",
    "Validate every field at startup, report all problems with `errors.Join`, and exit non-zero on failure.",
    "Pass narrow values or option structs into constructors; never read configuration from globals deep in the code.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Flags override defaults only for the flags given. What is printed?',
      code: `package main

import (
	"flag"
	"fmt"
	"time"
)

func main() {
	port := 8080
	timeout := 5 * time.Second
	debug := false
	fs := flag.NewFlagSet("app", flag.ContinueOnError)
	fs.IntVar(&port, "port", port, "")
	fs.DurationVar(&timeout, "timeout", timeout, "")
	fs.BoolVar(&debug, "debug", debug, "")
	err := fs.Parse([]string{"-timeout", "1m30s", "-debug", "extra", "-port=1"})
	fmt.Println(port, timeout, debug, err)
	fmt.Println(fs.Args())
}`,
      answer: `8080 1m30s true <nil>
[extra -port=1]`,
      explanation: "`-timeout 1m30s` (space form) and `-debug` are parsed. Parsing stops at the first non-flag argument `extra`, so `-port=1` is left in `fs.Args()` and the port keeps its default.",
    },
    {
      kind: 'mcq',
      prompt: 'Why use `flag.NewFlagSet(name, flag.ContinueOnError)` inside `Load` instead of `flag.Parse()`?',
      options: [
        'It parses faster',
        'It returns errors instead of exiting the process and avoids global state, so `Load` can be tested and called more than once',
        'It is the only way to parse durations',
        'The global flag set cannot parse `-flag=value`',
      ],
      answer: 1,
      explanation: "The global set uses `ExitOnError` and lives for the whole process; registering the same flag twice panics. A local set is a value you can create per call.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `errors.Join(errs...)` return when `errs` is empty?',
      options: ['An error with an empty message', 'nil', 'A panic', '`errors.ErrUnsupported`'],
      answer: 1,
      explanation: "`Join` discards nil errors and returns nil if nothing is left, so `return errors.Join(errs...)` is a clean way to end a validator.",
    },
    {
      kind: 'findbug',
      prompt: 'In production this service starts fine, then every request fails with "database URL not set". Click the line where the problem should have been caught at startup instead.',
      code: `func (c Config) Validate() error {
	var errs []error
	if c.Addr == "" {
		errs = append(errs, errors.New("addr is required"))
	}
	if c.ReadTimeout <= 0 {
		errs = append(errs, errors.New("read timeout must be positive"))
	}
	return errors.Join(errs...)
}`,
      bugLines: [9],
      explanation: "Validation never checks `DatabaseURL`, so the process boots with an unusable config. Add the required-field check before the final `return errors.Join(errs...)`.",
    },
  ],
  exercises: [
    {
      id: 'l5-configuration-ex1',
      title: 'Load and validate a config',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Load` already applies defaults and parses flags. Add validation so that it returns an error, and the **zero** `Config`, when:",
        "- `Port` is outside 1–65535;\n- `Env` is not one of `dev`, `staging`, `prod`;\n- `Timeout` is not positive;\n- `Env` is `prod` and `DBURL` is empty.",
        "Report **all** problems at once with `errors.Join`, and mention the setting's name (`port`, `env`, `timeout`, `db`) in each message.",
      ),
      starter: `package main

import (
	"errors"
	"flag"
	"fmt"
	"time"
)

type Config struct {
	Port    int
	Env     string
	Timeout time.Duration
	DBURL   string
}

// Load parses flags over defaults and validates the result.
func Load(args []string) (Config, error) {
	cfg := Config{Port: 8080, Env: "dev", Timeout: 30 * time.Second}
	fs := flag.NewFlagSet("app", flag.ContinueOnError)
	fs.IntVar(&cfg.Port, "port", cfg.Port, "TCP port")
	fs.StringVar(&cfg.Env, "env", cfg.Env, "dev, staging or prod")
	fs.DurationVar(&cfg.Timeout, "timeout", cfg.Timeout, "request timeout")
	fs.StringVar(&cfg.DBURL, "db", cfg.DBURL, "database URL (required in prod)")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}

	// TODO: validate. Port must be 1-65535, Env one of dev/staging/prod,
	// Timeout positive, and DBURL is required when Env is "prod".
	// Report every problem (errors.Join) and return the zero Config on error.
	_ = errors.Join

	return cfg, nil
}

func main() {
	cfg, err := Load([]string{"-port=9000", "-env=staging"})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      solution: `package main

import (
	"errors"
	"flag"
	"fmt"
	"time"
)

type Config struct {
	Port    int
	Env     string
	Timeout time.Duration
	DBURL   string
}

// Load parses flags over defaults and validates the result.
func Load(args []string) (Config, error) {
	cfg := Config{Port: 8080, Env: "dev", Timeout: 30 * time.Second}
	fs := flag.NewFlagSet("app", flag.ContinueOnError)
	fs.IntVar(&cfg.Port, "port", cfg.Port, "TCP port")
	fs.StringVar(&cfg.Env, "env", cfg.Env, "dev, staging or prod")
	fs.DurationVar(&cfg.Timeout, "timeout", cfg.Timeout, "request timeout")
	fs.StringVar(&cfg.DBURL, "db", cfg.DBURL, "database URL (required in prod)")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}

	var errs []error
	if cfg.Port < 1 || cfg.Port > 65535 {
		errs = append(errs, fmt.Errorf("port %d out of range 1-65535", cfg.Port))
	}
	switch cfg.Env {
	case "dev", "staging", "prod":
	default:
		errs = append(errs, fmt.Errorf("env %q must be dev, staging or prod", cfg.Env))
	}
	if cfg.Timeout <= 0 {
		errs = append(errs, fmt.Errorf("timeout must be positive, got %v", cfg.Timeout))
	}
	if cfg.Env == "prod" && cfg.DBURL == "" {
		errs = append(errs, errors.New("db is required in prod"))
	}
	if err := errors.Join(errs...); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func main() {
	cfg, err := Load([]string{"-port=9000", "-env=staging"})
	fmt.Printf("%+v %v\\n", cfg, err)
}`,
      hints: [
        "Declare `var errs []error` and append one `fmt.Errorf(...)` per failed rule.",
        "A `switch cfg.Env { case \"dev\", \"staging\", \"prod\": default: ... }` checks the allowed values neatly.",
        "Finish with `if err := errors.Join(errs...); err != nil { return Config{}, err }`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
	"time"
)

func TestDefaults(t *testing.T) {
	cfg, err := Load(nil)
	if err != nil {
		t.Fatalf("Load(nil) error: %v", err)
	}
	want := Config{Port: 8080, Env: "dev", Timeout: 30 * time.Second}
	if cfg != want {
		t.Fatalf("Load(nil) = %+v, want %+v", cfg, want)
	}
}

func TestOverrides(t *testing.T) {
	cfg, err := Load([]string{"-port=9000", "-env=prod", "-timeout=2s", "-db=postgres://db/app"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Config{Port: 9000, Env: "prod", Timeout: 2 * time.Second, DBURL: "postgres://db/app"}
	if cfg != want {
		t.Fatalf("got %+v, want %+v", cfg, want)
	}
}

func TestBadFlagValue(t *testing.T) {
	if _, err := Load([]string{"-timeout=5"}); err == nil {
		t.Fatal("-timeout=5 has no unit and must be rejected")
	}
	if _, err := Load([]string{"-verbose"}); err == nil {
		t.Fatal("an unknown flag must be an error")
	}
}

func TestRejectsInvalidValues(t *testing.T) {
	cases := map[string][]string{
		"port":    {"-port=70000"},
		"env":     {"-env=production"},
		"timeout": {"-timeout=0s"},
		"db":      {"-env=prod"},
	}
	for name, args := range cases {
		cfg, err := Load(args)
		if err == nil {
			t.Errorf("%s: Load(%q) = %+v, want an error", name, args, cfg)
			continue
		}
		if cfg != (Config{}) {
			t.Errorf("%s: on error Load must return the zero Config, got %+v", name, cfg)
		}
	}
}

func TestReportsAllProblems(t *testing.T) {
	_, err := Load([]string{"-port=0", "-env=qa", "-timeout=-1s"})
	if err == nil {
		t.Fatal("want an error")
	}
	for _, word := range []string{"port", "env", "timeout"} {
		if !strings.Contains(err.Error(), word) {
			t.Errorf("error %q does not mention %q: report every problem, not just the first", err, word)
		}
	}
}` },
      expectedOutputDescription: 'All five tests pass: defaults, overrides, flag errors, invalid values and multi-problem reporting.',
    },
  ],
  summary: [
    'Put every setting in one Config struct with defaults written as Go values.',
    'Load it once at startup with a private flag.FlagSet (ContinueOnError) over explicit args.',
    'Validate everything before starting; report all problems with errors.Join and exit non-zero.',
    'Pass configuration explicitly to constructors; avoid global config.',
    'Layer sources with clear precedence: defaults, file, environment, flags.',
  ],
  furtherReading: [
    { title: 'Package flag', url: 'https://pkg.go.dev/flag', kind: 'package' },
    { title: 'errors.Join', url: 'https://pkg.go.dev/errors#Join', kind: 'package' },
    { title: 'Go by Example: Command-Line Flags', url: 'https://gobyexample.com/command-line-flags', kind: 'tutorial' },
    { title: 'Uber Go Style Guide: Avoid mutable globals', url: 'https://github.com/uber-go/guide/blob/master/style.md#avoid-mutable-globals', kind: 'repo' },
  ],
  thinking: {
    model: 'Configuration is input to your program, read once at the front door. Load it into one typed struct, check all of it before doing any work, then hand each component only the part it needs.',
    questions: [
      'Where does each setting come from (default, file, env, flag), and which source wins?',
      'What happens if this value is missing or nonsense: a clear start-up error, or a failure on the first request?',
      'Which components read this setting, and do they get it as a parameter or reach for a global?',
      'Can a test build a Config without touching the real flags, environment or files?',
      'Which settings are secrets, and how are they kept out of logs?',
    ],
    approach: [
      'List every setting with its type, default, source and valid range before writing the loader.',
      'Write Load(args []string, lookup func(string) (string, bool)) (Config, error) using its own flag.FlagSet, so it is a pure function of its inputs.',
      'Validate every field, collect all the problems with errors.Join, and refuse to start if any exist.',
      'In main, pass sub-structs (DBConfig, HTTPConfig) into constructors instead of the whole Config or a package variable.',
      'Log the effective, redacted config once at start-up so operators can see what the process actually runs with.',
    ],
    rulesOfThumb: [
      'Only main should know where configuration comes from; libraries take typed parameters.',
      'Defaults should be safe for production or absent; a default that only works on a laptop belongs in a dev profile.',
      'Report every config error at once: fixing them one crash at a time wastes deploys.',
      'Precedence is usually flag over env over file over default; whatever you choose, write it down and test it.',
    ],
    misconceptions: [
      { myth: 'A global config variable is simpler than passing values around.', reality: 'It hides dependencies, makes tests share state, and lets code read settings before they were loaded; explicit parameters cost a few extra arguments.' },
    ],
    models: ['boundaries-and-contracts', 'zero-value-useful', 'short-feedback-loops'],
  },
}
