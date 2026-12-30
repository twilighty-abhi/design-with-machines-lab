import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-docker-basics',
  moduleId: 'l7-m16-docker',
  title: 'Containers for Go developers',
  minutes: 14,
  objectives: [
    'Explain images, layers and containers, and how the build cache decides what to rebuild',
    'Write a basic Dockerfile for a Go module that keeps the module-download layer cached',
    'Keep the build context small and secret-free with .dockerignore',
    'Run a Go service and its Postgres dependency locally with docker compose',
    'Write Go services that are container-friendly: env config, listen on all interfaces, retry dependencies',
  ],
  skills: ['production', 'cloud'],
  intro: md(
    "A **container image** is a read-only filesystem snapshot plus metadata (entrypoint, environment, exposed ports, user). A **container** is a process started from that image, isolated with Linux namespaces and limited with cgroups. It isn't a VM: it shares the host kernel, starts in milliseconds and runs one main process.",
    "Go already produces a single binary, so why bother? Because the image gives you a **reproducible, versioned unit of deployment** that every platform (Kubernetes, ECS, Cloud Run, Nomad) understands, and because your service's dependencies (Postgres, Redis) can run the same way on every laptop.",
    "This lesson builds intuition for images and layers, a first Dockerfile, and docker compose for local dependencies. The next lesson turns the Dockerfile into a small multi-stage build.",
  ),
  analogy: md(
    "An image is a stack of transparent sheets on an overhead projector. Each Dockerfile instruction adds one sheet (a layer) on top. Docker remembers each sheet; if you change sheet 4, sheets 1–3 are reused and every sheet above 4 must be redrawn. So you put the sheets that rarely change (base image, `go.mod`) at the bottom and the ones that change on every commit (your source) at the top.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'containers' } },
    caption: md(
      "A conceptual model of containers on one host. Each container is an ordinary Linux process with its own view of the filesystem (the image layers plus a thin writable layer), its own network namespace and its own cgroup limits. They all share the host kernel. Start and stop containers and watch which resources are isolated and which are shared.",
    ),
  },
  internals: md(
    "### Images and layers",
    "Each filesystem-changing instruction (`FROM`, `COPY`, `ADD`, `RUN`) produces a layer: a tarball of the files it added, changed or deleted. Layers are content-addressed (by SHA-256 digest), so identical layers are stored once and shared between images. An image is a manifest listing its layers plus a config (env, entrypoint, user, working dir). At run time the layers are stacked with a union filesystem (overlayfs) and a writable layer is added on top. That writable layer disappears when the container is removed, so containers should be treated as disposable.",
    "### The build cache",
    "BuildKit (the default builder since Docker Engine 23.0) reuses a layer if the instruction and its inputs are unchanged. For `COPY`, the inputs are the copied files' contents. The first changed instruction **invalidates every later layer**. That's why Go Dockerfiles copy `go.mod` and `go.sum` and run `go mod download` *before* copying the source: editing a `.go` file then reuses the downloaded-modules layer.",
    "### The build context",
    "`docker build .` sends the directory `.` (the **context**) to the builder. `COPY` can only read from the context. Anything in it can end up in an image if a `COPY . .` picks it up, including `.git`, local `.env` files and build output. A `.dockerignore` file excludes paths from the context.",
    "### Networking you need to know",
    "Each container gets its own network namespace, so `localhost` inside a container means **that container**. Two consequences for Go: a server must listen on all interfaces (`:8080`, not `localhost:8080`) or a published port can't reach it, and a client must reach another container by its compose service name (`db:5432`), not `localhost:5432`.",
  ),
  deepDive: md(
    "### A first Dockerfile",
    "This single-stage version works, but it ships the whole Go toolchain (the `golang` image is several hundred megabytes) to production. The next lesson fixes that with a multi-stage build.",
    fence(`# syntax=docker/dockerfile:1
FROM golang:1.27
WORKDIR /src

# Dependencies first: this layer stays cached until go.mod/go.sum change.
COPY go.mod go.sum ./
RUN go mod download

# Source last: changes on every commit.
COPY . .
RUN go build -o /usr/local/bin/api ./cmd/api

EXPOSE 8080
CMD ["api"]`, 'dockerfile'),
    "`EXPOSE` is documentation only; publishing happens with `docker run -p 8080:8080`. Use the exec form `CMD [\"api\"]` (a JSON array), not the shell form `CMD api`, so your binary is PID 1 and receives `SIGTERM` directly (more on that in the container runtime lesson).",
    "### .dockerignore",
    fence(`.git
.env
*.env
bin/
dist/
compose.yaml`, 'text'),
    "### Local dependencies with docker compose",
    "A `compose.yaml` next to your code describes the service and what it needs. Compose puts all services on one network where each is reachable by its service name.",
    fence(`services:
  api:
    build: .
    ports:
      - "8080:8080"
    environment:
      DATABASE_URL: postgres://app:app@db:5432/app?sslmode=disable
    depends_on:
      db:
        condition: service_healthy
  db:
    image: postgres:18
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: app
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 2s
      timeout: 5s
      retries: 10`, 'yaml'),
    "Common commands: `docker compose up -d db` (just the database, for running `go test` on the host against `localhost:5432` if you also publish its port), `docker compose up --build` (everything), `docker compose logs -f api`, and `docker compose down -v` (stop and delete volumes). `depends_on` with `condition: service_healthy` waits for the healthcheck locally, but production orchestrators such as Kubernetes have no such ordering, so your service must still retry its connections at startup.",
    "### Inspecting what you built",
    "`docker image ls` shows sizes, `docker image history <image>` shows each layer and the instruction that created it, and `docker run --rm -it <image> sh` lets you look around (only if the image has a shell).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

type Config struct {
	Addr            string
	DatabaseURL     string
	ShutdownTimeout time.Duration
}

// Load reads configuration from environment variables.
// getenv is os.Getenv in production and a map lookup in tests.
func Load(getenv func(string) string) (Config, error) {
	cfg := Config{Addr: ":8080", ShutdownTimeout: 10 * time.Second}
	if port := getenv("PORT"); port != "" {
		cfg.Addr = ":" + port // all interfaces, never "localhost:" in a container
	}
	cfg.DatabaseURL = getenv("DATABASE_URL")
	if cfg.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	if s := getenv("SHUTDOWN_TIMEOUT"); s != "" {
		d, err := time.ParseDuration(s)
		if err != nil {
			return Config{}, fmt.Errorf("SHUTDOWN_TIMEOUT: %w", err)
		}
		cfg.ShutdownTimeout = d
	}
	return cfg, nil
}

func fakeEnv(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func main() {
	// What compose would inject for the "api" service.
	cfg, err := Load(fakeEnv(map[string]string{
		"DATABASE_URL": "postgres://app:app@db:5432/app?sslmode=disable",
	}))
	fmt.Printf("%+v %v\\n", cfg, err)

	cfg, err = Load(fakeEnv(map[string]string{
		"PORT":             "9000",
		"DATABASE_URL":     "postgres://app:app@db:5432/app",
		"SHUTDOWN_TIMEOUT": "25s",
	}))
	fmt.Println(cfg.Addr, cfg.ShutdownTimeout, err)

	_, err = Load(fakeEnv(nil))
	fmt.Println(err)

	_, err = Load(fakeEnv(map[string]string{"DATABASE_URL": "x", "SHUTDOWN_TIMEOUT": "10"}))
	fmt.Println(err)
}`,
    expectedOutput: `{Addr::8080 DatabaseURL:postgres://app:app@db:5432/app?sslmode=disable ShutdownTimeout:10s} <nil>
:9000 25s <nil>
DATABASE_URL is required
SHUTDOWN_TIMEOUT: time: missing unit in duration "10"`,
  },
  walkthrough: [
    { lines: [9, 13], text: "Container platforms configure processes through **environment variables** (compose `environment:`, Kubernetes `env:`). One typed `Config` struct, built once at startup, keeps `os.Getenv` calls out of the rest of the code." },
    { lines: [17, 21], text: "Defaults are set first. The address is `\":\" + port`, which listens on **all** interfaces. `\"localhost:8080\"` would only accept connections from inside the container itself, so `docker run -p 8080:8080` would appear to hang or refuse." },
    { lines: [22, 25], text: "A required value with no sensible default fails fast at startup with a clear message. A container that exits immediately with \"DATABASE_URL is required\" is much easier to debug than one that starts and fails on the first request." },
    { lines: [26, 33], text: "Durations are parsed with `time.ParseDuration`, so operators write `25s` or `1m30s`. The error is wrapped with the variable name." },
    { lines: [36, 38], text: "Injecting `getenv` makes `Load` testable without touching the real process environment (in tests you can also use `t.Setenv`)." },
    { lines: [41, 58], text: "Four runs: compose-style defaults, overrides, a missing required value, and a malformed duration (`\"10\"` has no unit). Note the DSN host is `db`, the compose service name, not `localhost`." },
  ],
  mistakes: [
    {
      title: 'Copying the source before downloading modules',
      wrong: `FROM golang:1.27
WORKDIR /src
COPY . .
RUN go mod download
RUN go build -o /usr/local/bin/api ./cmd/api`,
      right: `FROM golang:1.27
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -o /usr/local/bin/api ./cmd/api`,
      explanation: "`COPY . .` changes whenever any file changes, which invalidates the `go mod download` layer below it. Every one-line code edit then re-downloads every module. Copy `go.mod`/`go.sum` first so the download layer is reused until dependencies actually change.",
    },
    {
      title: 'Listening on localhost inside the container',
      wrong: `http.ListenAndServe("localhost:8080", mux)`,
      right: `http.ListenAndServe(":8080", mux)`,
      explanation: "Inside a container, `localhost` is the container's own loopback interface. Port publishing (`-p 8080:8080`) forwards traffic to the container's network interface, where nothing is listening. Bind to all interfaces; the container's network namespace is the isolation boundary.",
    },
    {
      title: 'Connecting to a dependency at localhost',
      wrong: `DATABASE_URL=postgres://app:app@localhost:5432/app`,
      right: `DATABASE_URL=postgres://app:app@db:5432/app`,
      explanation: "From the `api` container, `localhost:5432` is the api container itself. Compose gives each service a DNS name on the shared network; use the service name. (When running the Go binary directly on your host against a published port, `localhost` is right; that's why the DSN belongs in config, not code.)",
    },
    {
      title: 'No .dockerignore',
      explanation: "Without one, `docker build .` sends `.git`, local `.env` files with real credentials, and old binaries to the builder, and `COPY . .` bakes them into a layer. Anyone who can pull the image can extract them with `docker save`, even if a later layer deletes the file. Add a `.dockerignore` before your first `COPY . .`.",
    },
  ],
  bestPractices: [
    "Order Dockerfile instructions from least to most frequently changing: base image, `go.mod`/`go.sum`, `go mod download`, then source.",
    "Use exec-form `CMD`/`ENTRYPOINT` (JSON arrays) so the Go binary is PID 1 and receives signals.",
    "Read all configuration from the environment into one typed struct at startup, and fail fast on missing required values.",
    "Listen on `:port`, reach other containers by service name, and retry dependency connections with backoff at startup.",
    "Keep secrets out of the build context and image; inject them at run time.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You edit one `.go` file and rebuild. Which layers of the deep-dive Dockerfile are rebuilt?',
      options: [
        'All of them, because the image tag changed',
        'Only `COPY . .` and the `go build` after it',
        '`go mod download` and everything after it',
        'None: BuildKit only rebuilds when go.mod changes',
      ],
      answer: 1,
      explanation: "The `FROM`, `COPY go.mod go.sum` and `go mod download` layers have unchanged inputs and come from cache. `COPY . .` sees a changed file, so it and every later instruction run again.",
    },
    {
      kind: 'findbug',
      prompt: 'The image builds, but `curl localhost:8080` from the host is refused after `docker run -p 8080:8080 api`. Click the line responsible.',
      code: `func main() {
	cfg, err := Load(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", healthz)
	addr := "127.0.0.1:8080"
	log.Fatal(http.ListenAndServe(addr, mux))
}`,
      bugLines: [8],
      explanation: "`127.0.0.1` inside the container is the container's own loopback. Published ports arrive on the container's network interface. Listen on `\":8080\"` (or `cfg.Addr`).",
    },
    {
      kind: 'mcq',
      prompt: 'In compose, `depends_on: db: condition: service_healthy` is set for `api`. What does it guarantee?',
      options: [
        'api restarts automatically whenever db restarts',
        'compose starts api only after db\'s healthcheck has passed',
        'api never loses its database connection',
        'Kubernetes will apply the same ordering when you deploy',
      ],
      answer: 1,
      explanation: "It only orders startup in compose. If the database restarts later, or you deploy to Kubernetes (which has no such ordering), your Go code must handle connection failures and retry.",
    },
    {
      kind: 'mcq',
      prompt: 'A developer adds `RUN rm .env` after `COPY . .` to remove a file with credentials. Is the secret gone from the image?',
      options: [
        'Yes, the file is deleted',
        'No, it still exists in the earlier COPY layer and can be extracted',
        'Yes, if the image is built with BuildKit',
        'Only if the container runs as non-root',
      ],
      answer: 1,
      explanation: "Layers are additive. The `rm` layer records a deletion marker, but the `COPY` layer still contains the file. Exclude it with `.dockerignore` so it never enters the context.",
    },
  ],
  exercises: [
    {
      id: 'l7-docker-basics-ex1',
      title: 'Retry a dependency at startup',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "In containers, your service can start before its database accepts connections. Implement `connectWithRetry`:",
        "- Call `dial` up to `attempts` times; return `(calls, nil)` on the first success.\n- Between failures, call `sleep` with 100ms, then 200ms, 400ms, ..., doubling but capped at 2s.\n- Don't sleep after the last attempt.\n- If every attempt fails, return `(attempts, err)` where `err` wraps the last dial error and its message contains `\"<attempts> attempts\"`, for example `gave up after 7 attempts: connection refused`.",
        "`sleep` is injected, so the tests run instantly and deterministically. In production you would pass `time.Sleep` (or a context-aware wait).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

// connectWithRetry calls dial until it succeeds or attempts run out.
// Between failed attempts it sleeps 100ms, then 200ms, 400ms, ... (doubling),
// capped at 2s. It returns the number of dial calls made and the last error.
// It never sleeps after the final attempt.
func connectWithRetry(dial func() error, attempts int, sleep func(time.Duration)) (int, error) {
	// TODO: retry up to attempts times with capped exponential backoff.
	err := dial()
	if err != nil {
		return 1, fmt.Errorf("gave up after 1 attempts: %w", err)
	}
	return 1, nil
}

func main() {
	calls := 0
	dial := func() error {
		calls++
		if calls < 4 {
			return errors.New("connection refused")
		}
		return nil
	}
	var slept []time.Duration
	n, err := connectWithRetry(dial, 10, func(d time.Duration) { slept = append(slept, d) })
	fmt.Println(n, err, slept)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

// connectWithRetry calls dial until it succeeds or attempts run out.
// Between failed attempts it sleeps 100ms, then 200ms, 400ms, ... (doubling),
// capped at 2s. It returns the number of dial calls made and the last error.
// It never sleeps after the final attempt.
func connectWithRetry(dial func() error, attempts int, sleep func(time.Duration)) (int, error) {
	delay := 100 * time.Millisecond
	var err error
	for i := 1; i <= attempts; i++ {
		if err = dial(); err == nil {
			return i, nil
		}
		if i == attempts {
			break
		}
		sleep(delay)
		delay = min(delay*2, 2*time.Second)
	}
	return attempts, fmt.Errorf("gave up after %d attempts: %w", attempts, err)
}

func main() {
	calls := 0
	dial := func() error {
		calls++
		if calls < 4 {
			return errors.New("connection refused")
		}
		return nil
	}
	var slept []time.Duration
	n, err := connectWithRetry(dial, 10, func(d time.Duration) { slept = append(slept, d) })
	fmt.Println(n, err, slept)
}`,
      hints: [
        "Loop `for i := 1; i <= attempts; i++`, returning `i, nil` as soon as `dial()` succeeds.",
        "Keep a `delay` variable starting at `100 * time.Millisecond`; after each sleep set `delay = min(delay*2, 2*time.Second)` (the `min` builtin works on durations).",
        "Check `if i == attempts { break }` before sleeping, and wrap the last error with `%w` so `errors.Is` still finds it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestSucceedsAfterFailures(t *testing.T) {
	calls := 0
	dial := func() error {
		calls++
		if calls < 3 {
			return errors.New("connection refused")
		}
		return nil
	}
	var slept []time.Duration
	n, err := connectWithRetry(dial, 5, func(d time.Duration) { slept = append(slept, d) })
	if err != nil || n != 3 {
		t.Fatalf("got (%d, %v), want (3, nil)", n, err)
	}
	want := []time.Duration{100 * time.Millisecond, 200 * time.Millisecond}
	if !reflect.DeepEqual(slept, want) {
		t.Fatalf("slept %v, want %v", slept, want)
	}
}

func TestGivesUpAndCaps(t *testing.T) {
	refused := errors.New("connection refused")
	var slept []time.Duration
	n, err := connectWithRetry(func() error { return refused }, 7, func(d time.Duration) { slept = append(slept, d) })
	if n != 7 {
		t.Fatalf("attempts = %d, want 7", n)
	}
	if !errors.Is(err, refused) {
		t.Fatalf("error %v should wrap the last dial error", err)
	}
	if !strings.Contains(err.Error(), "7 attempts") {
		t.Fatalf("error %q should mention the attempt count", err)
	}
	want := []time.Duration{
		100 * time.Millisecond, 200 * time.Millisecond, 400 * time.Millisecond,
		800 * time.Millisecond, 1600 * time.Millisecond, 2 * time.Second,
	}
	if !reflect.DeepEqual(slept, want) {
		t.Fatalf("slept %v, want %v (no sleep after the last attempt, cap at 2s)", slept, want)
	}
}

func TestFirstTry(t *testing.T) {
	var slept []time.Duration
	n, err := connectWithRetry(func() error { return nil }, 3, func(d time.Duration) { slept = append(slept, d) })
	if n != 1 || err != nil || len(slept) != 0 {
		t.Fatalf("got (%d, %v) with sleeps %v, want (1, nil) and no sleeps", n, err, slept)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass; `main` prints `4 <nil> [100ms 200ms 400ms]`.',
    },
  ],
  summary: [
    'An image is stacked, content-addressed layers plus config; a container is an isolated process running from it.',
    'The first changed instruction invalidates every later layer, so copy go.mod/go.sum and download modules before copying source.',
    'The build context is everything COPY can see; use .dockerignore to keep .git and secrets out.',
    'Inside a container, localhost is the container: listen on :port and reach dependencies by service name.',
    'docker compose runs your local dependencies; your service must still retry connections, because production has no start ordering.',
  ],
  furtherReading: [
    { title: 'Docker docs: Dockerfile reference', url: 'https://docs.docker.com/reference/dockerfile/', kind: 'official' },
    { title: 'Docker docs: Build context and .dockerignore', url: 'https://docs.docker.com/build/concepts/context/', kind: 'official' },
    { title: 'Docker docs: Build cache', url: 'https://docs.docker.com/build/cache/', kind: 'official' },
    { title: 'Docker docs: Control startup order in Compose', url: 'https://docs.docker.com/compose/how-tos/startup-order/', kind: 'official' },
    { title: 'Docker docs: Docker Compose', url: 'https://docs.docker.com/compose/', kind: 'official' },
  ],
  glossary: ['build-cache', 'go-sum', 'sd-container', 'sd-container-image', 'sd-multi-stage-build', 'sd-namespace'],
  thinking: {
    model:
      'An image is a stack of cached snapshots, one per instruction, and the cache is a chain: the first instruction whose inputs change throws away every layer after it. So order the Dockerfile from what changes least (base image, `go.mod`) to what changes most (your source).',
    questions: [
      'Which instruction is the first one whose inputs change on a typical commit?',
      'What is in the build context, and is there anything in it that must never leave my laptop?',
      'Inside the container, what does `localhost` mean, and which address does the service listen on?',
      'How does the service find its dependencies, and what happens if they are not ready yet?',
      'What exactly ended up in the image, and how big is it?',
    ],
    approach: [
      'Copy `go.mod` and `go.sum` and download modules before copying the source.',
      'Add a `.dockerignore` that excludes `.git`, build output, local env files and secrets.',
      'Make the service read config from the environment and listen on `:port`.',
      'Run it and its dependencies with compose, reaching them by service name.',
      'Make startup retry dependencies with backoff instead of relying on start order.',
      'Check layers and size with `docker history` and `docker image ls`.',
    ],
    rulesOfThumb: [
      'Anything `COPY` can see, a careless `COPY . .` can ship; keep the context lean.',
      'Listen on all interfaces inside the container; choose what the host exposes with published ports.',
      '`depends_on` orders startup, not readiness; the service still has to retry.',
    ],
    misconceptions: [
      {
        myth: 'A container is a lightweight virtual machine.',
        reality: 'It is an ordinary process on the host kernel, isolated with namespaces and limited with cgroups. There is no guest OS to boot.',
      },
      {
        myth: 'Deleting a file in a later layer removes it from the image.',
        reality: 'Earlier layers are immutable and still shipped; the file is only hidden. A secret copied in once stays in the image history.',
      },
    ],
    models: ['short-feedback-loops', 'where-is-the-state'],
  },
}
