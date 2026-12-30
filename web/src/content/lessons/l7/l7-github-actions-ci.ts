import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-github-actions-ci',
  moduleId: 'l7-m20-github-actions',
  title: 'A Go CI workflow',
  minutes: 14,
  objectives: [
    'Read and write a GitHub Actions workflow: triggers, jobs, steps and runners',
    'Install Go from go.mod with actions/setup-go and rely on its module and build caching',
    'Run integration tests against a Postgres service container',
    'Use a matrix correctly, including the GOTOOLCHAIN gotcha',
    'Restrict the GITHUB_TOKEN with least-privilege permissions, and surface failures as annotations',
  ],
  skills: ['production', 'testing'],
  intro: md(
    "GitHub Actions runs **workflows**: YAML files in `.github/workflows/`. A workflow is triggered by **events** (`push`, `pull_request`, a tag, a schedule) and contains **jobs**. Each job runs on a fresh virtual machine (a **runner**, such as `ubuntu-latest`) and executes **steps** in order: either shell commands (`run:`) or reusable **actions** (`uses:`). Jobs run in parallel unless one `needs` another.",
    "This lesson turns the pipeline from the CI/CD module into a workflow: a lint job, a unit-test job, an integration-test job with a real Postgres, and a vulnerability scan. Everything here is static configuration (the sandbox can't run GitHub's runners); the action versions and inputs match the actions' official READMEs as of this writing.",
  ),
  analogy: md(
    "A workflow is a recipe card pinned in the restaurant (your repo). The event is the order coming in. Each job is a separate cook at a separate, freshly cleaned station (runner) who follows their steps; some steps are \"use the house stock recipe\" (an action) instead of spelling everything out. Service containers are the delivery of fresh ingredients (a database) to that one station for the duration of the job.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "The CI half of a pipeline, as a conceptual model. In GitHub Actions, each box in the CI stage is typically its own **job**, running in parallel on separate runners: lint, unit tests, integration tests and the vulnerability scan. A failing job marks the pull request's check as failed.",
    ),
  },
  internals: md(
    "### What a runner gives you",
    "Each job starts on a clean VM with common tools preinstalled (Git, Docker, gcc on Linux). Nothing carries over between jobs or runs except what you explicitly cache or upload as an artifact. Steps in one job share the filesystem and environment.",
    "### actions/setup-go",
    "`actions/setup-go` downloads the requested Go version (or reads it from `go-version-file: go.mod`, which also honours a `toolchain` line) and adds it to `PATH`. Caching is **on by default**: it restores and saves the module cache and build cache, keyed by a hash of your dependency file. Since v6 the default key uses `go.mod`; set `cache-dependency-path: go.sum` to key on `go.sum` instead.",
    "### The GOTOOLCHAIN gotcha",
    "Since Go 1.21, if `go.mod` requires a newer Go than the installed one, the `go` command **downloads and runs** the newer toolchain (default `GOTOOLCHAIN=auto`). A matrix entry \"Go 1.26\" on a module that says `go 1.27` therefore silently tests with 1.27. A version matrix is mostly useful for **libraries** whose `go` line is older than the newest release; set `GOTOOLCHAIN: local` so each entry really uses its own version.",
    "### Service containers",
    "A job can declare `services:`, containers that start before the steps and stop after. On an Ubuntu runner with steps running directly on the VM (not in a job container), you map ports (`5432:5432`) and connect to `localhost`. Health-check options make the job wait until the database is ready.",
    "### The GITHUB_TOKEN",
    "Every job gets an automatically created `GITHUB_TOKEN` scoped to the repository. Its default permissions depend on repository and organization settings and can be broad. Declare `permissions:` at the top of the workflow (`contents: read` for CI) and widen it per job only where needed. A compromised dependency or action in a CI job then can't push code or publish packages.",
    "### Annotations",
    "Steps can print **workflow commands** such as `::error file=price/label_test.go,line=7::message`. GitHub turns these into annotations on the run and inline on the pull request's diff. Message text must escape `%`, `\\r` and `\\n`; property values additionally escape `:` and `,`.",
  ),
  deepDive: md(
    "### .github/workflows/ci.yml",
    fence(`name: ci

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod
      - name: gofmt
        run: test -z "$(gofmt -l .)"
      - run: go mod tidy -diff
      - run: go vet ./...
      - run: go tool staticcheck ./...

  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod
      - run: go test -race -shuffle=on -coverprofile=cover.out ./...
      - run: go tool cover -func=cover.out | tail -n 1

  integration:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:18
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: app
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U app -d app"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    env:
      TEST_DATABASE_URL: postgres://app:app@localhost:5432/app?sslmode=disable
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod
      - run: go test -race -count=1 -run Integration ./...

  vuln:
    runs-on: ubuntu-latest
    steps:
      - uses: golang/govulncheck-action@v1
        with:
          go-version-file: go.mod`, 'yaml'),
    "Notes:",
    "- `concurrency` cancels the previous run for the same branch when you push again, saving runner minutes.\n- `go-version-file: go.mod` keeps the CI Go version in one place: your module.\n- The integration tests find the database through `TEST_DATABASE_URL` and should `t.Skip` when it is unset, so `go test ./...` still works on a laptop without Postgres.\n- `golang/govulncheck-action` checks out the repository and installs Go itself; it fails the job when vulnerabilities are found (with the default text output).",
    "### The integration-test side in Go",
    fence(`func TestIntegrationOrders(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping integration test")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	// ... run migrations into a fresh schema, exercise the repository ...
}`),
    "### A library version matrix",
    fence(`  test-matrix:
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
        go: ['1.26', '1.27']
    env:
      GOTOOLCHAIN: local
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version: \${{ matrix.go }}
      - run: go test ./...`, 'yaml fragment'),
    "Six jobs (3 OSes × 2 Go versions) run in parallel. `fail-fast: false` lets the others finish when one fails, so you see the whole picture.",
    "### Hardening checklist",
    "- Top-level `permissions: contents: read`; grant more per job.\n- For third-party actions, consider pinning to a full commit SHA instead of a tag, since tags can be moved.\n- Don't run untrusted pull-request code with secrets: `pull_request` from forks gets no secrets by default; be very careful with `pull_request_target`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"strings"
)

// Recorded from \`go test -json ./...\` (Go 1.27.5); Time fields removed.
const stream = \`{"Action":"start","Package":"example.com/shop/price"}
{"Action":"run","Package":"example.com/shop/price","Test":"TestLabel"}
{"Action":"output","Package":"example.com/shop/price","Test":"TestLabel","Output":"=== RUN   TestLabel\\n","OutputType":"frame"}
{"Action":"output","Package":"example.com/shop/price","Test":"TestLabel","Output":"    label_test.go:7: Label(1999) = \\"$19.99\\", want \\"$19.90\\"\\n","OutputType":"error"}
{"Action":"output","Package":"example.com/shop/price","Test":"TestLabel","Output":"--- FAIL: TestLabel (0.00s)\\n","OutputType":"frame"}
{"Action":"fail","Package":"example.com/shop/price","Test":"TestLabel","Elapsed":0}
{"Action":"run","Package":"example.com/shop/price","Test":"TestTotal"}
{"Action":"pass","Package":"example.com/shop/price","Test":"TestTotal","Elapsed":0}
{"Action":"fail","Package":"example.com/shop/price","Elapsed":0.066}
\`

type event struct {
	Action     string
	Package    string
	Test       string
	Output     string
	OutputType string
}

// annotate turns failed tests into GitHub Actions ::error commands,
// so failures show up inline on the pull request diff.
func annotate(r io.Reader, module string, w io.Writer) (failed int, err error) {
	dec := json.NewDecoder(r) // reads a stream of JSON values
	errLines := map[string]string{}
	for {
		var e event
		if err := dec.Decode(&e); err == io.EOF {
			return failed, nil
		} else if err != nil {
			return failed, err
		}
		key := e.Package + "." + e.Test
		switch {
		case e.Action == "output" && e.OutputType == "error":
			errLines[key] = strings.TrimSpace(e.Output) // "label_test.go:7: msg"
		case e.Action == "fail" && e.Test != "":
			failed++
			file, rest, _ := strings.Cut(errLines[key], ":")
			line, msg, _ := strings.Cut(rest, ": ")
			dir := strings.TrimPrefix(strings.TrimPrefix(e.Package, module), "/")
			fmt.Fprintf(w, "::error file=%s,line=%s,title=%s failed::%s\\n",
				path.Join(dir, file), line, e.Test, msg)
		}
	}
}

func main() {
	n, err := annotate(strings.NewReader(stream), "example.com/shop", os.Stdout)
	fmt.Println("failed tests:", n, err)
}`,
    expectedOutput: `::error file=price/label_test.go,line=7,title=TestLabel failed::Label(1999) = "$19.99", want "$19.90"
failed tests: 1 <nil>`,
  },
  walkthrough: [
    { lines: [12, 22], text: "A real `go test -json` stream recorded with Go 1.27.5, one JSON object per line. Note `OutputType` (new in Go 1.27): `error` marks the `t.Errorf` line, `frame` marks the `=== RUN`/`--- FAIL` framing." },
    { lines: [24, 30], text: "Only the fields we need. `encoding/json` matches field names case-insensitively, so no struct tags are required here." },
    { lines: [34, 43], text: "`json.Decoder` reads a **stream** of concatenated JSON values; `Decode` returns `io.EOF` when the stream ends cleanly." },
    { lines: [44, 47], text: "Remember the last error output per test. Its text looks like `label_test.go:7: Label(1999) = ...`, with the file name relative to the package directory." },
    { lines: [48, 55], text: "On a test's `fail` event, split out file, line and message and print an `::error` command. The file path must be relative to the repository root, so the package directory (`price`) is derived from the import path and joined on. This sample message needs no escaping; the exercise handles messages that do." },
    { lines: [59, 62], text: "In a workflow you'd run `go test -json ./... | go run ./tools/annotate` in a step, and the failure would appear inline on line 7 of `price/label_test.go` in the pull request." },
  ],
  mistakes: [
    {
      title: 'Leaving the GITHUB_TOKEN with broad default permissions',
      wrong: `name: ci
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest`,
      right: `name: ci
on: [push, pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest`,
      explanation: "Without a `permissions` block, the token gets the repository's default, which may include write access. Every step and every third-party action can use it. Start from read-only and grant extra scopes only to the jobs that need them.",
    },
    {
      title: 'Connecting to the service container by its name from steps on the runner',
      wrong: `env:
  TEST_DATABASE_URL: postgres://app:app@postgres:5432/app`,
      right: `services:
  postgres:
    ports:
      - 5432:5432
env:
  TEST_DATABASE_URL: postgres://app:app@localhost:5432/app`,
      explanation: "The service's name (`postgres`) is only resolvable from inside a **job container** (`container:`). When steps run directly on the runner VM, map the port and use `localhost`.",
    },
    {
      title: 'A Go version matrix that silently tests one version',
      wrong: `# go.mod says: go 1.27
matrix:
  go: ['1.26', '1.27']`,
      right: `env:
  GOTOOLCHAIN: local   # and a go line low enough for every entry`,
      explanation: "With the default `GOTOOLCHAIN=auto`, the Go 1.26 entry sees `go 1.27` in `go.mod` and downloads 1.27, so both entries test 1.27. With `GOTOOLCHAIN: local` it fails loudly instead, telling you the matrix doesn't make sense for this module.",
    },
    {
      title: 'Adding a separate cache step on top of setup-go',
      wrong: `- uses: actions/setup-go@v7
- uses: actions/cache@v4
  with:
    path: ~/go/pkg/mod
    key: go-\${{ hashFiles('go.sum') }}`,
      right: `- uses: actions/setup-go@v7
  with:
    go-version-file: go.mod
    cache-dependency-path: go.sum   # only if you want go.sum as the key`,
      explanation: "`setup-go` already caches the module and build caches. A second cache of the same directories wastes time and can restore stale content. Configure `setup-go` instead (or set `cache: false` if you really need custom caching).",
    },
  ],
  bestPractices: [
    "Start every workflow with `permissions: contents: read` and grant more per job.",
    "Use `go-version-file: go.mod` and let `setup-go` handle caching.",
    "Split lint, unit tests, integration tests and vulnerability scanning into parallel jobs.",
    "Run integration tests against service containers, and skip them cleanly when the DSN is unset.",
    "Use `concurrency` with `cancel-in-progress` for branch builds, and surface failures as annotations.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This integration job can\'t reach the database: `dial tcp: lookup postgres: no such host`. Click the line to fix.',
      code: `integration:
  runs-on: ubuntu-latest
  services:
    postgres:
      image: postgres:18
      env:
        POSTGRES_PASSWORD: app
      ports:
        - 5432:5432
  env:
    TEST_DATABASE_URL: postgres://postgres:app@postgres:5432/postgres
  steps:
    - uses: actions/checkout@v7
    - uses: actions/setup-go@v7
      with:
        go-version-file: go.mod
    - run: go test -count=1 -run Integration ./...`,
      bugLines: [11],
      explanation: "The steps run on the runner VM, not in a job container, so the hostname `postgres` doesn't resolve. The port is mapped, so use `localhost:5432`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `actions/setup-go@v7` cache by default?',
      options: [
        'Nothing; you must add actions/cache',
        'The Go module cache and build cache, keyed by a hash of the dependency file (go.mod by default)',
        'Only the downloaded Go toolchain',
        'Test results from previous runs',
      ],
      answer: 1,
      explanation: "Caching is on by default in setup-go and covers modules and build outputs. Since v6 the default key is based on `go.mod`; `cache-dependency-path` changes it.",
    },
    {
      kind: 'mcq',
      prompt: 'A module\'s go.mod says `go 1.27`. A matrix job installs Go 1.26 and runs `go test ./...` with default settings. What happens?',
      options: [
        'The build fails: go.mod requires 1.27',
        'The go command downloads Go 1.27 and the tests run with 1.27',
        'The tests run with 1.26 and ignore the go line',
        'setup-go refuses to install 1.26',
      ],
      answer: 1,
      explanation: "With `GOTOOLCHAIN=auto` (the default), the go command switches to a toolchain that satisfies `go.mod`. Set `GOTOOLCHAIN: local` to make the mismatch an error instead.",
    },
    {
      kind: 'predict',
      prompt: 'What workflow command does this print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	msg := "want 100%\\ngot 99%"
	esc := strings.NewReplacer("%", "%25", "\\r", "%0D", "\\n", "%0A").Replace(msg)
	fmt.Printf("::warning file=main.go,line=3::%s\\n", esc)
}`,
      answer: `::warning file=main.go,line=3::want 100%25%0Agot 99%25`,
      explanation: "`%` becomes `%25` and the newline becomes `%0A`. `strings.NewReplacer` does a single pass, so the `%` introduced by `%0A` isn't escaped again.",
    },
  ],
  exercises: [
    {
      id: 'l7-github-actions-ci-ex1',
      title: 'Escape workflow commands',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "GitHub's toolkit escapes workflow commands like this:",
        "- **Message data:** `%` → `%25`, `\\r` → `%0D`, `\\n` → `%0A`.\n- **Property values** (`file`, `title`, ...): the same, plus `:` → `%3A` and `,` → `%2C`.",
        "Implement `escapeData`, `escapeProperty` and `errorCommand`, which formats `::error file=<file>,line=<line>,title=<title>::<msg>` with each part escaped correctly. Unescaped, a `:` in a title ends the property list early, and a newline in a message cuts the annotation off.",
      ),
      starter: `package main

import "fmt"

// escapeData escapes a workflow command's message.
func escapeData(s string) string {
	// TODO: escape %, \\r and \\n. With strings.ReplaceAll, do % first.
	return s
}

// escapeProperty escapes a workflow command property value (file, title...).
func escapeProperty(s string) string {
	// TODO: like escapeData, plus : and ,
	return s
}

// errorCommand formats an ::error workflow command for one file and line.
func errorCommand(file string, line int, title, msg string) string {
	// TODO: escape each part with the right function.
	return fmt.Sprintf("::error file=%s,line=%d,title=%s::%s", file, line, title, msg)
}

func main() {
	fmt.Println(errorCommand("price/label_test.go", 7, "TestLabel: wrong label", "got \\"$19.99\\"\\nwant \\"$19.90\\""))
	fmt.Println(errorCommand("price/total.go", 12, "coverage, 50%", "dropped by 5%"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// escapeData escapes a workflow command's message.
func escapeData(s string) string {
	return strings.NewReplacer("%", "%25", "\\r", "%0D", "\\n", "%0A").Replace(s)
}

// escapeProperty escapes a workflow command property value (file, title...).
func escapeProperty(s string) string {
	return strings.NewReplacer("%", "%25", "\\r", "%0D", "\\n", "%0A", ":", "%3A", ",", "%2C").Replace(s)
}

// errorCommand formats an ::error workflow command for one file and line.
func errorCommand(file string, line int, title, msg string) string {
	return fmt.Sprintf("::error file=%s,line=%d,title=%s::%s",
		escapeProperty(file), line, escapeProperty(title), escapeData(msg))
}

func main() {
	fmt.Println(errorCommand("price/label_test.go", 7, "TestLabel: wrong label", "got \\"$19.99\\"\\nwant \\"$19.90\\""))
	fmt.Println(errorCommand("price/total.go", 12, "coverage, 50%", "dropped by 5%"))
}`,
      hints: [
        "`strings.NewReplacer(\"%\", \"%25\", \"\\r\", \"%0D\", \"\\n\", \"%0A\").Replace(s)` does all replacements in one pass.",
        "If you chain `strings.ReplaceAll` calls instead, replace `%` first; otherwise you'd turn the `%` in `%0A` into `%25`.",
        "In `errorCommand`, use `escapeProperty` for file and title, `escapeData` for the message.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestEscapeData(t *testing.T) {
	tests := map[string]string{
		"plain message":      "plain message",
		"line1\\nline2":       "line1%0Aline2",
		"crlf\\r\\n":           "crlf%0D%0A",
		"100% sure":          "100%25 sure",
		"%0A is not newline": "%250A is not newline",
		"a:b,c":              "a:b,c",
	}
	for in, want := range tests {
		if got := escapeData(in); got != want {
			t.Errorf("escapeData(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestEscapeProperty(t *testing.T) {
	tests := map[string]string{
		"price/label_test.go": "price/label_test.go",
		"TestX: bad, worse":   "TestX%3A bad%2C worse",
		"50%\\n":               "50%25%0A",
		"C:\\\\dir":             "C%3A\\\\dir",
	}
	for in, want := range tests {
		if got := escapeProperty(in); got != want {
			t.Errorf("escapeProperty(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestErrorCommand(t *testing.T) {
	got := errorCommand("price/label_test.go", 7, "TestLabel: wrong label", "got \\"$19.99\\"\\nwant \\"$19.90\\"")
	want := "::error file=price/label_test.go,line=7,title=TestLabel%3A wrong label::got \\"$19.99\\"%0Awant \\"$19.90\\""
	if got != want {
		t.Fatalf("got  %s\\nwant %s", got, want)
	}
}` },
      expectedOutputDescription: '`TestEscapeData`, `TestEscapeProperty` and `TestErrorCommand` pass.',
    },
  ],
  summary: [
    'A workflow is triggered by events and runs jobs in parallel on fresh runners; steps are shell commands or actions.',
    'actions/setup-go installs Go from go.mod and caches modules and build outputs by default.',
    'Service containers give integration tests a real Postgres; from steps on the runner, connect via localhost and the mapped port.',
    'With GOTOOLCHAIN=auto, a version matrix can silently test the go.mod version; use GOTOOLCHAIN: local.',
    'Set permissions: contents: read at the top, and turn failures into ::error annotations.',
  ],
  furtherReading: [
    { title: 'GitHub Docs: Workflow syntax for GitHub Actions', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax', kind: 'official' },
    { title: 'GitHub Docs: Building and testing Go', url: 'https://docs.github.com/en/actions/tutorials/build-and-test-code/go', kind: 'official' },
    { title: 'GitHub Docs: Creating PostgreSQL service containers', url: 'https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers', kind: 'official' },
    { title: 'GitHub Docs: Workflow commands', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands', kind: 'official' },
    { title: 'actions/setup-go', url: 'https://github.com/actions/setup-go', kind: 'repo' },
    { title: 'Go Toolchains (GOTOOLCHAIN)', url: 'https://go.dev/doc/toolchain', kind: 'official' },
  ],
  glossary: ['toolchain-directive', 'race-detector', 'go-test', 'sd-ci', 'go-vet', 'gofmt', 'module-cache'],
  thinking: {
    model:
      'Each job is a brand-new, empty machine that runs your steps from top to bottom and is then thrown away. Anything a step needs (Go, caches, a database, permissions) must be asked for explicitly, and anything the job is given, an attacker who compromises that job is given too.',
    questions: [
      'Which events trigger this workflow, and whose code does it run (pull requests from forks)?',
      'What does the `GITHUB_TOKEN` allow here, and is that the least this job needs?',
      'Which Go version actually ran, and could `GOTOOLCHAIN` have switched it?',
      'From a step on the runner, how do I reach a service container: `localhost` and a mapped port, or its name?',
      'When the job fails, can I see why without opening the raw log?',
    ],
    approach: [
      'Set top-level `permissions: contents: read` and grant more per job only where needed.',
      'Install Go with `actions/setup-go` and `go-version-file`, relying on its built-in caching.',
      'Split lint, unit tests, integration tests and the vulnerability scan into parallel jobs.',
      'Declare service containers with health checks and connect through `localhost` and the mapped port.',
      'In version matrices set `GOTOOLCHAIN: local` and print `go version` to prove which version ran.',
    ],
    rulesOfThumb: [
      'Pin third-party actions to a full commit SHA; first-party actions at least to a major version.',
      'Do not add `actions/cache` for Go on top of `setup-go`; it already caches modules and build outputs.',
      'Keep the logic in a repo script and the workflow thin, so a local run matches CI.',
    ],
    misconceptions: [
      {
        myth: 'A Go version matrix tests each listed version.',
        reality: 'With `GOTOOLCHAIN=auto`, a `go.mod` that requires a newer Go makes every job download and use that version, so the matrix silently tests one.',
      },
      {
        myth: 'Secrets are safe in workflows because they are masked in logs.',
        reality: 'Masking only hides exact matches in output; a compromised step can still read and send them elsewhere. Give secrets and token scopes only to jobs that need them.',
      },
    ],
    models: ['think-like-an-attacker', 'short-feedback-loops'],
  },
}
