import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-ops-twelve-factor',
  moduleId: 'b2-m6-twelve-factor',
  title: 'The twelve-factor app',
  minutes: 16,
  glossary: ['sd-twelve-factor', 'sd-backing-service', 'sd-build-release-run', 'sd-disposability', 'sd-configmap'],
  objectives: [
    'List the twelve factors and explain the problem each one solves',
    'Map each factor to a Go binary running in a container',
    'Judge which factors still hold as written and where current practice differs (secrets, telemetry)',
    'Load and validate configuration from an injected environment, reporting every problem at once',
  ],
  skills: ['architecture', 'cloud', 'production'],
  intro: md(
    "[The Twelve-Factor App](https://12factor.net/) is a methodology for building services that deploy cleanly to cloud platforms. Engineers at Heroku wrote it in 2011 from what they saw across many apps on their platform; in November 2024 it was [open-sourced](https://12factor.net/blog/open-source-announcement) so the community can modernize it. It is not a framework: it is a set of twelve constraints on how an app treats its code, configuration, dependencies, processes and logs.",
    "The goal is an app that can be **built once and deployed many times** (staging, production, a developer's laptop, ten replicas), **scaled by running more copies**, and **replaced at any moment** by the platform. Most of what Kubernetes, container platforms and PaaS offerings assume about an application is in these twelve factors, which is why they remain the vocabulary of cloud-native design.",
  ),
  analogy: md(
    "Think of a shipping container. The contents (your build) are packed once and sealed. The same container goes on a truck, a train or a ship (environments); the label on the outside (config) says where it is going, not the contents. Cranes (the platform) can move, stack or replace containers without opening them, because every container has the same shape and handles. An app that needs someone to open it and edit a file before it can travel is not a container; it is luggage.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "Factor V in motion: **build** turns a commit into an immutable artifact (a Go binary in an image), **release** combines that artifact with one environment's config, and **run** starts processes from a release. Step through the pipeline and note that nothing is compiled or edited at run time; rolling back means running an older release.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
      caption: md(
        "A rolling deployment replaces processes one at a time. It only works if processes are **disposable** (IX: start fast, shut down gracefully), **stateless** (VI: nothing important lives in a process), and configured from the environment (III), so the new release starts with the same config as the old one.",
      ),
    },
  ],
  internals: md(
    "### The twelve factors, and what they mean for a Go service",
    "1. **[Codebase](https://12factor.net/codebase)**: one codebase in version control, many deploys. One repo (or one module path in a monorepo) per app; staging and production run different commits of the same code, not different code.\n2. **[Dependencies](https://12factor.net/dependencies)**: declare and isolate them explicitly. Go does this well: `go.mod` and `go.sum` pin every module, and a statically linked binary carries its dependencies with it. Don't rely on tools being present on the host (shelling out to `curl` or `convert`).\n3. **[Config](https://12factor.net/config)**: store config in the environment. Anything that varies between deploys (URLs, credentials, feature flags, ports) is read at startup, never compiled in or committed. The litmus test from the site: could you open-source the codebase right now without leaking credentials?\n4. **[Backing services](https://12factor.net/backing-services)**: treat databases, caches, queues and SMTP as **attached resources** located by config. Swapping a local Postgres for a managed one is a config change, not a code change.\n5. **[Build, release, run](https://12factor.net/build-release-run)**: strictly separate stages. Build compiles an artifact; release = build + config, with a unique id; run executes a release. Releases are immutable and you roll back by running an older one.\n6. **[Processes](https://12factor.net/processes)**: execute the app as one or more **stateless, share-nothing** processes. Sessions, uploads and caches that must survive go to backing services. (Next lesson goes deep on this.)\n7. **[Port binding](https://12factor.net/port-binding)**: the app is self-contained and exports HTTP by binding a port itself. A Go binary with `net/http` is exactly this: no external web server or app container required.\n8. **[Concurrency](https://12factor.net/concurrency)**: scale out via the process model: more processes (replicas) of each process type (web, worker). Inside a Go process, goroutines handle concurrency; across machines, you run more copies.\n9. **[Disposability](https://12factor.net/disposability)**: fast startup and graceful shutdown on `SIGTERM`, so processes can be started or stopped at a moment's notice.\n10. **[Dev/prod parity](https://12factor.net/dev-prod-parity)**: keep the time, personnel and tools gaps small. Same backing service types in dev and prod (Postgres in a container, not SQLite on your laptop), deploy often.\n11. **[Logs](https://12factor.net/logs)**: treat logs as event streams. The app writes unbuffered to stdout; it does not manage log files or rotation. The platform captures, routes and stores the stream.\n12. **[Admin processes](https://12factor.net/admin-processes)**: run one-off admin tasks (migrations, backfills, consoles) as one-off processes from the **same release**, with the same config, not from a developer's laptop against production.",
    "### Which still hold, and where practice moved on",
    "- **Still central**: codebase, dependencies, build/release/run, processes, port binding, disposability, logs to stdout, admin processes from the same release. Container platforms are built on these assumptions.\n- **Config in env, but secrets often not**: environment variables are visible to every child process, can end up in crash reports and `/proc/<pid>/environ`, and are easy to print by accident. Many teams keep non-secret config in env vars but mount secrets as files or fetch them from a secret manager at startup. The **principle** (config is separate from code and set per deploy) holds; env vars are one mechanism. Kubernetes supports both (ConfigMaps and Secrets as env vars or mounted files).\n- **Concurrency**: \"process types\" map naturally to Kubernetes Deployments, but scaling is now usually automatic (autoscalers) rather than a manual process count.\n- **Missing topics**: the original text predates today's telemetry, security and API-contract practices. Kevin Hoffman's book *Beyond the Twelve-Factor App* (O'Reilly, 2016) proposes adding API first, telemetry, and authentication/authorization.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A twelve-factor Go service and its attached resources',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 80, y: 260 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 240, y: 260, replicas: 2 },
            { id: 'web', kind: 'go-service', label: 'web processes (stateless)', x: 440, y: 260, replicas: 4, config: { PORT: '8080 (VII)', DATABASE_URL: 'from env (III)', logs: 'stdout (XI)' } },
            { id: 'queue', kind: 'rabbitmq', label: 'Job queue (backing service)', x: 440, y: 470, replicas: 2 },
            { id: 'worker', kind: 'worker', label: 'worker processes', x: 680, y: 470, replicas: 2, config: { processType: 'worker (VIII)', release: 'same as web' } },
            { id: 'db', kind: 'postgres', label: 'Postgres (attached resource)', x: 680, y: 260, replicas: 2 },
            { id: 'cache', kind: 'redis', label: 'Redis: sessions', x: 680, y: 90, replicas: 2 },
            { id: 'migrate', kind: 'worker', label: 'one-off: migrate (XII)', x: 900, y: 260, config: { schedule: 'once per release, same build and config' } },
            { id: 'mon', kind: 'monitoring', label: 'Log + metrics pipeline', x: 240, y: 470 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-w', from: 'lb', to: 'web', protocol: 'http' },
            { id: 'w-db', from: 'web', to: 'db', protocol: 'sql' },
            { id: 'w-c', from: 'web', to: 'cache', protocol: 'redis' },
            { id: 'w-q', from: 'web', to: 'queue', protocol: 'amqp', async: true, label: 'enqueue job' },
            { id: 'q-wk', from: 'queue', to: 'worker', protocol: 'amqp', async: true },
            { id: 'wk-db', from: 'worker', to: 'db', protocol: 'sql' },
            { id: 'm-db', from: 'migrate', to: 'db', protocol: 'sql', label: 'ALTER TABLE ...' },
            { id: 'w-mon', from: 'web', to: 'mon', protocol: 'otlp', async: true, label: 'stdout stream collected' },
          ],
          flows: [
            {
              id: 'req', name: 'A request: any replica can serve it', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-w', note: 'any of 4 identical processes' },
                { edge: 'w-c', note: 'session from Redis, not process memory' },
                { edge: 'w-c', reverse: true },
                { edge: 'w-db' },
                { edge: 'w-db', reverse: true },
                { edge: 'w-q', note: 'slow work handed to the worker process type' },
                { edge: 'lb-w', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Every box that holds state (Postgres, Redis, the queue) is a **backing service** located by a URL in config; the Go processes hold none, so any replica can serve any request and the platform may kill one at any time. Web and worker are two **process types** of the same release, scaled independently. The migration is a **one-off admin process** run from that same release.",
    ),
  },
  tradeoffs: md(
    "- **Following the factors** makes an app portable across platforms, easy to scale horizontally and safe to redeploy constantly. The cost is discipline: no local files, no in-memory sessions, no \"just SSH in and edit the config\", and backing services for things that would be simpler in-process.\n- **Env vars for config** are universal and language-neutral, but flat (no nesting or types), unvalidated until you validate them, and risky for secrets. Files or a config service add structure and secret handling at the cost of another moving part.\n- **Strict dev/prod parity** (real Postgres, real Kafka locally) catches integration bugs early but makes local setups heavier; containers made this much cheaper than it was in 2011.\n- **Not every app is a twelve-factor web app**: a stateful database, a desktop tool or a batch job on a single machine legitimately breaks several factors. The methodology is for network services you want to scale and redeploy freely.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"strconv"
)

// V. Build, release, run: one immutable build, identified once.
const buildID = "build-4f2a9c1"

// III. Config: everything that varies between deploys comes from the environment.
type Config struct {
	Port        int    // VII. Port binding: the app serves HTTP on this port itself
	DatabaseURL string // IV. Backing services: attached by URL, swappable by config
	Debug       bool
}

func LoadConfig(getenv func(string) string) (Config, error) {
	c := Config{Port: 8080}
	if p := getenv("PORT"); p != "" {
		n, err := strconv.Atoi(p)
		if err != nil {
			return Config{}, fmt.Errorf("PORT: %w", err)
		}
		c.Port = n
	}
	c.DatabaseURL = getenv("DATABASE_URL")
	if c.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	c.Debug = getenv("LOG_LEVEL") == "debug"
	return c, nil
}

// XI. Logs: an event stream on stdout. The platform adds timestamps and routes it;
// time is dropped here only so the output is deterministic.
func newLogger(debug bool) *slog.Logger {
	level := slog.LevelInfo
	if debug {
		level = slog.LevelDebug
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
}

func start(deploy string, env map[string]string) {
	cfg, err := LoadConfig(func(k string) string { return env[k] })
	if err != nil {
		fmt.Printf("%s: refusing to start: %v\\n", deploy, err)
		return
	}
	log := newLogger(cfg.Debug)
	db, _ := url.Parse(cfg.DatabaseURL)
	// Never log the full URL: it contains the password.
	log.Info("starting", "release", buildID+"@"+deploy, "port", cfg.Port, "db_host", db.Host)
	log.Debug("debug logging enabled")
}

func main() {
	// Same build, three deploys: only the environment differs.
	start("staging", map[string]string{
		"DATABASE_URL": "postgres://app:s3cret@db.staging.internal/app",
		"LOG_LEVEL":    "debug",
	})
	start("production", map[string]string{
		"PORT":         "9000",
		"DATABASE_URL": "postgres://app:pr0d@db-primary.prod.internal/app",
	})
	start("misconfigured", map[string]string{"PORT": "eighty"})
}`,
    expectedOutput: `{"level":"INFO","msg":"starting","release":"build-4f2a9c1@staging","port":8080,"db_host":"db.staging.internal"}
{"level":"DEBUG","msg":"debug logging enabled"}
{"level":"INFO","msg":"starting","release":"build-4f2a9c1@production","port":9000,"db_host":"db-primary.prod.internal"}
misconfigured: refusing to start: PORT: strconv.Atoi: parsing "eighty": invalid syntax`,
  },
  walkthrough: [
    { lines: [12, 13], text: "**V. Build, release, run**: the build has one identity. A release is that build plus one environment's config, which is why the log line says `build-4f2a9c1@staging`." },
    { lines: [15, 20], text: "**III. Config** is a plain struct. **IV**: the database is just a URL; pointing it at another server is a config change. **VII**: the app binds its own port." },
    { lines: [22, 37], text: "`LoadConfig` takes `getenv` as a function, so `main` can pass `os.Getenv` and tests can pass a map. It applies defaults, parses types and fails fast on a missing required value." },
    { lines: [39, 55], text: "**XI. Logs** go to stdout as JSON lines via `log/slog`, at a level chosen by config. The platform adds timestamps and ships the stream; the app never opens a log file. (The time attribute is removed here only to make the output deterministic.)" },
    { lines: [57, 68], text: "Startup: load config, refuse to start if it is invalid, and log the release. Only the database **host** is logged: the full URL carries a password." },
    { lines: [70, 81], text: "The same build started with three environments. Staging gets debug logs, production a different port and database, and the misconfigured deploy refuses to start. It reports only the first problem, which is what the exercise improves on." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    instructions: md(
      "**Experiment 1 (simulation).** Roll out a new version and break its config (the new pods cannot start). Watch the rollout stall with old pods still serving: because config is validated at startup and the process exits non-zero, the platform never sends traffic to a broken release. Now imagine the app instead started happily and failed on the first request that needed the database: the rollout would complete and every pod would be broken.",
      "**Experiment 2 (Go, real execution).** In the example, change `newLogger` to write to a file under `/tmp` instead of `os.Stdout` and run it. The output disappears from the playground, exactly as logs disappear from `kubectl logs` and every log pipeline when an app writes to files inside a container. Then add `\"PORT\": \"0\"` to production's environment: `LoadConfig` accepts it because it only checks that the value is an integer. That gap is what the exercise closes.",
    ),
  },
  production: md(
    "- **Validate config at startup and exit non-zero on error**, listing every problem. Health checks and rollouts then stop a bad release before it takes traffic.\n- **Keep secrets out of logs and out of the image**: inject them at run time (secret manager, mounted files or env), redact URLs, and never print the whole config.\n- **One artifact through all environments**: build the image once in CI, tag it with the commit, and promote the same digest from staging to production. Rebuilding per environment breaks factor V.\n- **Log to stdout as structured JSON** with request ids; let the platform add timestamps, retention and routing.\n- **Run migrations as one-off jobs** (a Kubernetes Job or a pre-deploy step) from the same image as the release, and make them backward compatible so old and new processes can run side by side during a rollout.\n- **Dev/prod parity**: use Docker Compose or similar to run the real backing services locally.",
  ),
  mistakes: [
    {
      title: 'Config baked into the build',
      wrong: `const dbURL = "postgres://app:pr0d@db-primary.prod.internal/app"`,
      right: `dbURL := os.Getenv("DATABASE_URL") // validated at startup`,
      explanation: "A constant forces a rebuild per environment (breaking build/release/run), and commits a credential to version control where it lives forever in history. Read deploy-specific values at startup.",
    },
    {
      title: 'Config files selected by environment name',
      wrong: `cfg := loadYAML("config/" + os.Getenv("APP_ENV") + ".yaml") // dev, staging, prod`,
      explanation: "Named environments in code do not scale: every new deploy (a second region, a load-test copy, a developer's branch) needs a new file in the repo, and secrets tend to end up in those files. Twelve-factor config is a set of independent variables per deploy, not a named bundle.",
    },
    {
      title: 'Writing logs to files inside the container',
      explanation: "Files inside a container's writable layer vanish when the container is replaced and are invisible to `kubectl logs` and log collectors. They can also fill the node's disk. Write to stdout/stderr.",
    },
    {
      title: 'Failing lazily on bad config',
      explanation: "An app that starts with an unparseable `SHUTDOWN_TIMEOUT` and only notices during shutdown, or with no `DATABASE_URL` and only fails on the first query, passes its rollout and fails in production. Parse and validate everything before serving.",
    },
  ],
  bestPractices: [
    "Build one immutable artifact per commit and promote it unchanged through every environment.",
    "Read deploy-specific config at startup through an injectable function; validate it fully and fail fast.",
    "Keep processes stateless; put sessions, files and caches that must survive in backing services located by config.",
    "Bind your own port with `net/http`, log JSON to stdout, and shut down gracefully on SIGTERM.",
    "Run admin tasks as one-off processes from the same release and config.",
    "Treat secrets as config with extra care: injected at run time, never logged, never committed.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The same build reads config from two environments. What does this print?',
      code: `package main

import (
	"fmt"
	"strconv"
)

func port(getenv func(string) string) int {
	if p, err := strconv.Atoi(getenv("PORT")); err == nil {
		return p
	}
	return 8080
}

func main() {
	staging := map[string]string{}
	prod := map[string]string{"PORT": "9000"}
	broken := map[string]string{"PORT": "90o0"}
	for _, env := range []map[string]string{staging, prod, broken} {
		fmt.Println(port(func(k string) string { return env[k] }))
	}
}`,
      answer: `8080
9000
8080`,
      explanation: "A missing `PORT` gives `Atoi(\"\")`, an error, so the default 8080 applies. `9000` parses. The typo `90o0` also fails to parse and **silently** falls back to 8080: the process starts on the wrong port. Defaults are fine for missing values; invalid values should be reported, not replaced.",
    },
    {
      kind: 'mcq',
      prompt: 'Which practice violates factor V (build, release, run)?',
      options: [
        'Tagging an image with the commit SHA and deploying it to staging, then production',
        'Rebuilding the Docker image separately for production with production settings compiled in',
        'Rolling back by redeploying the previous release',
        'Injecting DATABASE_URL at container start',
      ],
      answer: 1,
      explanation: "A per-environment build means production runs an artifact that was never tested in staging, and config is compiled into code. Build once; combine the same build with different config to make releases.",
    },
    {
      kind: 'mcq',
      prompt: 'A web process stores uploaded files in its local `/data` directory and serves them later. Which factor does this break most directly?',
      options: [
        'VII. Port binding',
        'II. Dependencies',
        'VI. Processes (stateless, share-nothing)',
        'XII. Admin processes',
      ],
      answer: 2,
      explanation: "With several replicas, the file exists on only one of them, and it disappears when that process is replaced. Uploads belong in a backing service such as object storage.",
    },
    {
      kind: 'findbug',
      prompt: 'Which line goes against twelve-factor logging?',
      code: `func main() {
	cfg := mustLoadConfig(os.Getenv)
	f, _ := os.OpenFile("/var/log/app.log", os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	logger := slog.New(slog.NewJSONHandler(f, nil))
	logger.Info("starting", "port", cfg.Port)
	srv := &http.Server{Addr: fmt.Sprintf(":%d", cfg.Port), Handler: routes(logger)}
	log.Fatal(srv.ListenAndServe())
}`,
      bugLines: [3, 4],
      explanation: "The app manages its own log file. Factor XI says to write the event stream unbuffered to stdout and let the execution environment collect and route it: `slog.NewJSONHandler(os.Stdout, nil)`. (Ignoring the `OpenFile` error is a second problem.)",
    },
  ],
  exercises: [
    {
      id: 'b2-twelve-factor-config',
      title: 'A config loader that reports every problem',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Load(env map[string]string) (Config, error)`. The environment is **injected** (a map here; in `main`, one built from `os.Environ()`) so it can be tested.",
        fence(`PORT              optional, default 8080; an integer in 1..65535
DATABASE_URL      required
LOG_LEVEL         optional, default "info"; one of debug, info, warn, error
SHUTDOWN_TIMEOUT  optional, default 10s; a Go duration greater than 0`, 'text'),
        "Report **every** problem at once: collect one error per invalid variable, each message **starting with the variable name**, and return `errors.Join(errs...)` (which prints one error per line). A variable that is present but invalid is an error, not a reason to use the default.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"time"
)

type Config struct {
	Port            int
	DatabaseURL     string
	LogLevel        string
	ShutdownTimeout time.Duration
}

// Load builds a Config from an injected environment (os.Environ in main,
// a map in tests). Rules:
//
//	PORT              optional, default 8080; an integer in 1..65535
//	DATABASE_URL      required
//	LOG_LEVEL         optional, default "info"; one of debug, info, warn, error
//	SHUTDOWN_TIMEOUT  optional, default 10s; a Go duration greater than 0
//
// Load reports every problem at once: it returns an error joining one error
// per invalid variable, each message starting with the variable name.
func Load(env map[string]string) (Config, error) {
	c := Config{Port: 8080, LogLevel: "info", ShutdownTimeout: 10 * time.Second}
	// TODO: read and validate PORT, DATABASE_URL, LOG_LEVEL and SHUTDOWN_TIMEOUT,
	// collecting one error per invalid variable, and return errors.Join(errs...).
	_ = strconv.Atoi
	_ = errors.Join
	_ = fmt.Errorf
	return c, nil
}

func main() {
	_, err := Load(map[string]string{"PORT": "eighty", "LOG_LEVEL": "loud"})
	fmt.Println(err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"time"
)

type Config struct {
	Port            int
	DatabaseURL     string
	LogLevel        string
	ShutdownTimeout time.Duration
}

// Load builds a Config from an injected environment (os.Environ in main,
// a map in tests). Rules:
//
//	PORT              optional, default 8080; an integer in 1..65535
//	DATABASE_URL      required
//	LOG_LEVEL         optional, default "info"; one of debug, info, warn, error
//	SHUTDOWN_TIMEOUT  optional, default 10s; a Go duration greater than 0
//
// Load reports every problem at once: it returns an error joining one error
// per invalid variable, each message starting with the variable name.
func Load(env map[string]string) (Config, error) {
	c := Config{Port: 8080, LogLevel: "info", ShutdownTimeout: 10 * time.Second}
	var errs []error

	if v, ok := env["PORT"]; ok {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 65535 {
			errs = append(errs, fmt.Errorf("PORT: %q is not a port number (1-65535)", v))
		} else {
			c.Port = n
		}
	}

	c.DatabaseURL = env["DATABASE_URL"]
	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL: required"))
	}

	if v, ok := env["LOG_LEVEL"]; ok {
		switch v {
		case "debug", "info", "warn", "error":
			c.LogLevel = v
		default:
			errs = append(errs, fmt.Errorf("LOG_LEVEL: %q is not one of debug, info, warn, error", v))
		}
	}

	if v, ok := env["SHUTDOWN_TIMEOUT"]; ok {
		d, err := time.ParseDuration(v)
		if err != nil || d <= 0 {
			errs = append(errs, fmt.Errorf("SHUTDOWN_TIMEOUT: %q is not a positive duration", v))
		} else {
			c.ShutdownTimeout = d
		}
	}

	if len(errs) > 0 {
		return Config{}, errors.Join(errs...)
	}
	return c, nil
}

func main() {
	_, err := Load(map[string]string{"PORT": "eighty", "LOG_LEVEL": "loud"})
	fmt.Println(err)
}`,
      hints: [
        "Use `v, ok := env[\"PORT\"]` to distinguish missing (use the default) from present-but-invalid (an error).",
        "`strconv.Atoi` then a range check for PORT; `time.ParseDuration` for SHUTDOWN_TIMEOUT (note `\"10\"` without a unit is an error).",
        "Append each problem to `var errs []error` and finish with `if len(errs) > 0 { return Config{}, errors.Join(errs...) }`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strings"
	"testing"
	"time"
)

func TestDefaults(t *testing.T) {
	c, err := Load(map[string]string{"DATABASE_URL": "postgres://db/app"})
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	want := Config{Port: 8080, DatabaseURL: "postgres://db/app", LogLevel: "info", ShutdownTimeout: 10 * time.Second}
	if c != want {
		t.Fatalf("got %+v, want %+v", c, want)
	}
}

func TestOverrides(t *testing.T) {
	c, err := Load(map[string]string{
		"PORT": "9000", "DATABASE_URL": "postgres://db/app",
		"LOG_LEVEL": "debug", "SHUTDOWN_TIMEOUT": "25s",
	})
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if c.Port != 9000 || c.LogLevel != "debug" || c.ShutdownTimeout != 25*time.Second {
		t.Fatalf("got %+v", c)
	}
}

func TestReportsEveryProblem(t *testing.T) {
	_, err := Load(map[string]string{
		"PORT": "70000", "LOG_LEVEL": "loud", "SHUTDOWN_TIMEOUT": "-5s",
	})
	if err == nil {
		t.Fatal("want an error for an invalid environment")
	}
	msg := err.Error()
	for _, name := range []string{"PORT", "DATABASE_URL", "LOG_LEVEL", "SHUTDOWN_TIMEOUT"} {
		if !strings.Contains(msg, name) {
			t.Errorf("error does not mention %s:\\n%s", name, msg)
		}
	}
	if n := len(strings.Split(msg, "\\n")); n != 4 {
		t.Errorf("want 4 problems (one per line, errors.Join), got %d:\\n%s", n, msg)
	}
}

func TestSingleProblems(t *testing.T) {
	base := func() map[string]string { return map[string]string{"DATABASE_URL": "postgres://db/app"} }
	for _, tc := range []struct{ key, val string }{
		{"PORT", "eighty"}, {"PORT", "0"}, {"LOG_LEVEL", "INFO "}, {"SHUTDOWN_TIMEOUT", "10"}, {"SHUTDOWN_TIMEOUT", "0s"},
	} {
		env := base()
		env[tc.key] = tc.val
		if _, err := Load(env); err == nil || !strings.HasPrefix(err.Error(), tc.key) {
			t.Errorf("%s=%q: err = %v, want an error starting with %s", tc.key, tc.val, err, tc.key)
		}
	}
}` },
      expectedOutputDescription: 'Defaults and overrides load; four bad variables produce four errors, each naming its variable.',
    },
  ],
  realWorld: md(
    "- [12factor.net](https://12factor.net/) is the original text: each factor has its own short page, worth reading in full. The [open-source announcement](https://12factor.net/blog/open-source-announcement) (November 2024) explains that Heroku created it in 2011 and that the community is now refreshing it because \"many of the details have started to show their age\".\n- Kubernetes encodes several factors directly: [ConfigMaps](https://kubernetes.io/docs/concepts/configuration/configmap/) and Secrets supply config as env vars or files (III), Deployments run identical stateless replicas (VI, VIII), Jobs run one-off tasks (XII), `kubectl logs` reads the container's stdout (XI), and pods receive `SIGTERM` with a grace period before being killed (IX).\n- Go fits the methodology unusually well: a single static binary (II), `net/http` binding its own port (VII), `log/slog` writing JSON to stdout (XI) and `os/signal` for graceful shutdown (IX).",
  ),
  goConnection: {
    lessons: ['l5-configuration', 'l5-env-vars', 'l5-graceful-shutdown', 'l3-slog-basics', 'l2-modules-deps', 'l7-docker-multistage', 'l7-secrets', 'l7-k8s-deploying'],
    note: md(
      "Inject the environment as `func(string) string` (pass `os.Getenv`) or a `map[string]string` so config loading is a pure, table-testable function. Use `strconv` and `time.ParseDuration` for types, `errors.Join` to report all problems, and exit non-zero from `main` on failure. `go.mod`/`go.sum` plus a multi-stage Docker build give factors II and V; `log/slog` with `slog.NewJSONHandler(os.Stdout, ...)` gives XI; `signal.NotifyContext` plus `http.Server.Shutdown` gives IX (next lesson).",
    ),
  },
  summary: [
    'Twelve-factor (Heroku, 2011; open-sourced 2024) constrains how a service treats code, config, dependencies, processes and logs.',
    'Build once, combine with per-deploy config into immutable releases, run processes from a release.',
    'Processes are stateless and disposable; all durable state lives in backing services located by config.',
    'Logs are an event stream on stdout; admin tasks are one-off processes from the same release.',
    'The principles hold; mechanisms have evolved (secrets as files or from managers, telemetry beyond logs).',
  ],
  furtherReading: [
    { title: 'The Twelve-Factor App', url: 'https://12factor.net/', kind: 'official' },
    { title: 'Twelve-Factor App Methodology is now Open Source', url: 'https://12factor.net/blog/open-source-announcement', kind: 'blog' },
    { title: 'III. Config', url: 'https://12factor.net/config', kind: 'official' },
    { title: 'Kubernetes: ConfigMaps', url: 'https://kubernetes.io/docs/concepts/configuration/configmap/', kind: 'official' },
    { title: 'log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
  ],
  thinking: {
    model: 'One immutable build artifact runs everywhere; everything that differs between environments is injected from outside at start-up, and everything that must survive lives outside the process. Each factor is a way of keeping that line clean.',
    questions: [
      'Could I promote this exact binary or image from staging to production without rebuilding it?',
      'What is different between environments, and is every difference coming from injected config?',
      'If this process vanished right now, what would be lost?',
      'Where do logs, metrics and traces go, and does the process care?',
      'How are migrations and one-off admin tasks run, and do they use the same release as the app?',
    ],
    approach: [
      'Diff two environments and list every difference; each one should be a config value, not a code path or a separate file.',
      'Check the build: one command, pinned dependencies, no environment name compiled in.',
      'Kill a running instance and see what breaks; anything lost is state that belongs in a backing service.',
      'Load and validate all config at start-up, report every problem at once, and refuse to start on any error.',
      'Run admin tasks as one-off processes from the same image with the same config.',
    ],
    rulesOfThumb: [
      'If you are tempted to write `if env == "production"`, you are missing a config value.',
      'Environment variables are fine for ordinary config; for secrets, prefer mounted files or a secrets manager where available.',
      'Fail fast at start-up on bad config: a crash-looping deploy is far easier to diagnose than a bad request at 3 a.m.',
      'Treat the factors as goals, not a checklist; a factor that does not fit your platform needs a written reason.',
    ],
    misconceptions: [
      { myth: 'Twelve-factor is a Heroku-specific relic.', reality: 'Container platforms assume the same contract: immutable images, injected config, stdout logs and disposable processes.' },
    ],
    models: ['where-is-the-state', 'boundaries-and-contracts', 'short-feedback-loops'],
  },
}
