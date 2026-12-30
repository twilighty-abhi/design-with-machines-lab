import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"crypto/sha256"
	"fmt"
)

// A job in a pipeline: it runs after every job in needs has succeeded.
type Job struct {
	Name  string
	Needs []string
	Run   func(a *Artifact) error
}

// Artifact is built once; every environment receives the same digest.
type Artifact struct{ Digest string }

func run(jobs []Job) map[string]string {
	status := map[string]string{}
	art := &Artifact{}
	done := 0
	for done < len(jobs) {
		for _, j := range jobs {
			if status[j.Name] != "" {
				continue
			}
			ready, skip := true, false
			for _, n := range j.Needs {
				switch status[n] {
				case "":
					ready = false
				case "failure", "skipped":
					skip = true
				}
			}
			switch {
			case skip:
				status[j.Name] = "skipped"
			case !ready:
				continue
			case j.Run(art) != nil:
				status[j.Name] = "failure"
			default:
				status[j.Name] = "success"
			}
			fmt.Printf("%-18s %s\\n", j.Name, status[j.Name])
			done++
		}
	}
	return status
}

func pipeline(testsPass bool) []Job {
	deploy := func(env string) func(a *Artifact) error {
		return func(a *Artifact) error {
			fmt.Printf("  deploy %s to %s\\n", a.Digest, env)
			return nil
		}
	}
	return []Job{
		{Name: "test", Run: func(*Artifact) error {
			if !testsPass {
				return fmt.Errorf("TestCheckout failed")
			}
			return nil
		}},
		{Name: "image", Needs: []string{"test"}, Run: func(a *Artifact) error {
			sum := sha256.Sum256([]byte("server binary built from commit 3f9c2e1"))
			a.Digest = fmt.Sprintf("sha256:%x", sum[:6])
			fmt.Println("  built", a.Digest)
			return nil
		}},
		{Name: "deploy-staging", Needs: []string{"image"}, Run: deploy("staging")},
		{Name: "deploy-production", Needs: []string{"deploy-staging"}, Run: deploy("production")},
	}
}

func main() {
	fmt.Println("== push, tests pass ==")
	run(pipeline(true))
	fmt.Println("== push, a test fails ==")
	st := run(pipeline(false))
	fmt.Println("deployed anywhere:", st["deploy-staging"] == "success")
}
`

const orderStarter = `package main

import (
	"errors"
	"fmt"
)

var (
	ErrUnknownJob = errors.New("unknown job in needs")
	ErrCycle      = errors.New("dependency cycle")
)

// Order returns the jobs in an order where every job comes after all the
// jobs it needs. When several jobs are ready at once, the alphabetically
// smallest goes first, so the order is deterministic.
func Order(needs map[string][]string) ([]string, error) {
	// TODO: count unmet needs per job, start from the jobs with none,
	// repeatedly take the smallest ready job, and detect cycles.
	return nil, nil
}

func main() {
	fmt.Println(Order(map[string][]string{
		"test":              nil,
		"lint":              nil,
		"image":             {"test", "lint"},
		"deploy-staging":    {"image"},
		"deploy-production": {"deploy-staging"},
	}))
}
`

const orderSolution = `package main

import (
	"errors"
	"fmt"
	"slices"
)

var (
	ErrUnknownJob = errors.New("unknown job in needs")
	ErrCycle      = errors.New("dependency cycle")
)

// Order returns the jobs in an order where every job comes after all the
// jobs it needs. When several jobs are ready at once, the alphabetically
// smallest goes first, so the order is deterministic.
func Order(needs map[string][]string) ([]string, error) {
	waiting := map[string]int{}
	dependents := map[string][]string{}
	for job, deps := range needs {
		waiting[job] = len(deps)
		for _, d := range deps {
			if _, ok := needs[d]; !ok {
				return nil, fmt.Errorf("%w: %s needs %s", ErrUnknownJob, job, d)
			}
			dependents[d] = append(dependents[d], job)
		}
	}
	var ready []string
	for job, n := range waiting {
		if n == 0 {
			ready = append(ready, job)
		}
	}
	var order []string
	for len(ready) > 0 {
		slices.Sort(ready)
		job := ready[0]
		ready = ready[1:]
		order = append(order, job)
		for _, dep := range dependents[job] {
			waiting[dep]--
			if waiting[dep] == 0 {
				ready = append(ready, dep)
			}
		}
	}
	if len(order) != len(needs) {
		return nil, ErrCycle
	}
	return order, nil
}

func main() {
	fmt.Println(Order(map[string][]string{
		"test":              nil,
		"lint":              nil,
		"image":             {"test", "lint"},
		"deploy-staging":    {"image"},
		"deploy-production": {"deploy-staging"},
	}))
}
`

const orderTest = `package main

import (
	"errors"
	"slices"
	"testing"
)

func TestOrderPipeline(t *testing.T) {
	got, err := Order(map[string][]string{
		"test":              nil,
		"lint":              nil,
		"vulncheck":         nil,
		"image":             {"test", "lint", "vulncheck"},
		"deploy-staging":    {"image"},
		"e2e":               {"deploy-staging"},
		"deploy-production": {"e2e", "deploy-staging"},
	})
	want := []string{"lint", "test", "vulncheck", "image", "deploy-staging", "e2e", "deploy-production"}
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("Order = %v, %v; want %v, nil", got, err, want)
	}
}

func TestOrderTiesAreAlphabetical(t *testing.T) {
	got, err := Order(map[string][]string{"c": nil, "b": {"a"}, "a": nil, "d": {"a"}})
	want := []string{"a", "b", "c", "d"}
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("Order = %v, %v; want %v, nil", got, err, want)
	}
}

func TestOrderEmpty(t *testing.T) {
	got, err := Order(map[string][]string{})
	if err != nil || len(got) != 0 {
		t.Fatalf("Order(empty) = %v, %v; want [], nil", got, err)
	}
}

func TestOrderErrors(t *testing.T) {
	if _, err := Order(map[string][]string{"image": {"tset"}}); !errors.Is(err, ErrUnknownJob) {
		t.Errorf("unknown need: err = %v, want ErrUnknownJob", err)
	}
	cyc := map[string][]string{"a": {"c"}, "b": {"a"}, "c": {"b"}, "d": nil}
	if _, err := Order(cyc); !errors.Is(err, ErrCycle) {
		t.Errorf("cycle: err = %v, want ErrCycle", err)
	}
	if _, err := Order(map[string][]string{"a": {"a"}}); !errors.Is(err, ErrCycle) {
		t.Errorf("self-need: err = %v, want ErrCycle", err)
	}
}
`

const promoteStarter = `package main

import (
	"errors"
	"fmt"
)

var (
	ErrUnknownEnv  = errors.New("unknown environment")
	ErrNotVerified = errors.New("artifact not verified in the previous stage")
)

// Stages in promotion order. "build" is where artifacts are created.
var Stages = []string{"build", "staging", "production"}

// Event records what happened to an artifact digest in a stage.
type Event struct {
	Stage  string
	Digest string
	Passed bool // build succeeded / checks passed after deploying there
}

// CanPromote reports whether digest may be deployed to target: the most
// recent event for that digest in the stage just before target must exist
// and have Passed. History is in chronological order.
func CanPromote(history []Event, digest, target string) error {
	// TODO
	return nil
}

func main() {
	h := []Event{{"build", "sha256:aa", true}, {"staging", "sha256:aa", true}}
	fmt.Println(CanPromote(h, "sha256:aa", "production"))
	fmt.Println(CanPromote(h, "sha256:bb", "production"))
}
`

const promoteSolution = `package main

import (
	"errors"
	"fmt"
)

var (
	ErrUnknownEnv  = errors.New("unknown environment")
	ErrNotVerified = errors.New("artifact not verified in the previous stage")
)

// Stages in promotion order. "build" is where artifacts are created.
var Stages = []string{"build", "staging", "production"}

// Event records what happened to an artifact digest in a stage.
type Event struct {
	Stage  string
	Digest string
	Passed bool // build succeeded / checks passed after deploying there
}

// CanPromote reports whether digest may be deployed to target: the most
// recent event for that digest in the stage just before target must exist
// and have Passed. History is in chronological order.
func CanPromote(history []Event, digest, target string) error {
	i := -1
	for k, s := range Stages {
		if s == target {
			i = k
		}
	}
	if i <= 0 {
		return fmt.Errorf("%w: %q", ErrUnknownEnv, target)
	}
	prev := Stages[i-1]
	found, passed := false, false
	for _, e := range history {
		if e.Stage == prev && e.Digest == digest {
			found, passed = true, e.Passed
		}
	}
	if !found || !passed {
		return fmt.Errorf("%w: %s in %s", ErrNotVerified, digest, prev)
	}
	return nil
}

func main() {
	h := []Event{{"build", "sha256:aa", true}, {"staging", "sha256:aa", true}}
	fmt.Println(CanPromote(h, "sha256:aa", "production"))
	fmt.Println(CanPromote(h, "sha256:bb", "production"))
}
`

const promoteTest = `package main

import (
	"errors"
	"testing"
)

func TestCanPromote(t *testing.T) {
	h := []Event{
		{"build", "sha256:aa", true},
		{"build", "sha256:bb", true},
		{"build", "sha256:cc", false},
		{"staging", "sha256:aa", true},
		{"staging", "sha256:bb", true},
		{"staging", "sha256:bb", false}, // smoke test failed on a later deploy
		{"staging", "sha256:dd", true},  // never built by this pipeline? still verified in staging
	}
	tests := []struct {
		digest, target string
		want           error
	}{
		{"sha256:aa", "staging", nil},
		{"sha256:aa", "production", nil},
		{"sha256:bb", "staging", nil},
		{"sha256:bb", "production", ErrNotVerified},
		{"sha256:cc", "staging", ErrNotVerified},
		{"sha256:ee", "staging", ErrNotVerified},
		{"sha256:ee", "production", ErrNotVerified},
		{"sha256:dd", "production", nil},
		{"sha256:aa", "build", ErrUnknownEnv},
		{"sha256:aa", "prod", ErrUnknownEnv},
	}
	for _, tt := range tests {
		err := CanPromote(h, tt.digest, tt.target)
		if tt.want == nil && err != nil || tt.want != nil && !errors.Is(err, tt.want) {
			t.Errorf("CanPromote(%s, %s) = %v, want %v", tt.digest, tt.target, err, tt.want)
		}
	}
}

func TestRecoveryAfterFailure(t *testing.T) {
	h := []Event{
		{"build", "sha256:aa", true},
		{"staging", "sha256:aa", false},
		{"staging", "sha256:aa", true}, // flaky smoke check re-run passed
	}
	if err := CanPromote(h, "sha256:aa", "production"); err != nil {
		t.Fatalf("latest staging event passed, got %v", err)
	}
	if err := CanPromote(nil, "sha256:aa", "production"); !errors.Is(err, ErrNotVerified) {
		t.Fatalf("empty history: got %v, want ErrNotVerified", err)
	}
}
`

const workflow = `name: ci-cd

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod
      - run: go vet ./...
      - run: go test -race ./...
      - name: Scan for known vulnerabilities
        run: go run golang.org/x/vuln/cmd/govulncheck@latest ./...

  image:
    needs: test
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: ghcr.io/example/hello:\${{ github.sha }}

  deploy-staging:
    needs: image
    runs-on: ubuntu-latest
    environment: staging
    steps:
      # Cluster credentials come from your cloud's login action (not shown).
      - run: kubectl set image deployment/hello hello=ghcr.io/example/hello:\${{ github.sha }}
      - run: kubectl rollout status deployment/hello --timeout=120s
      - run: curl --fail --retry 5 --retry-all-errors https://staging.example.com/readyz

  deploy-production:
    needs: deploy-staging
    runs-on: ubuntu-latest
    environment: production # protection rule: required reviewers approve first
    steps:
      - run: kubectl set image deployment/hello hello=ghcr.io/example/hello:\${{ github.sha }}
      - run: kubectl rollout status deployment/hello --timeout=120s`

export const lesson: Lesson = {
  id: 'b6-delivery-cicd',
  moduleId: 'b6-m5-delivery',
  title: 'CI/CD pipelines',
  minutes: 16,
  glossary: ['sd-ci', 'sd-cd', 'sd-image-digest', 'sd-provenance', 'sd-build-release-run'],
  objectives: [
    'Distinguish continuous integration, continuous delivery and continuous deployment',
    'Describe a pipeline as a dependency graph of jobs with gates between environments',
    'Apply "build once, promote the same artifact" and identify artifacts by digest, not mutable tag',
    'Read a GitHub Actions workflow that tests a Go service, builds an image and deploys it through staging to production',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "Every change to a service travels the same road: someone commits, the code is compiled and tested, an artifact is built, and that artifact is deployed to one environment after another until it serves users. Done by hand, this road is slow and every trip is slightly different. A **CI/CD pipeline** makes it automatic, repeatable and observable.",
    "**Continuous integration (CI)** means everyone merges small changes into the main branch frequently, and each merge is verified by an automated build and test run. **Continuous delivery** extends that: every change that passes the pipeline produces an artifact that *could* go to production at the push of a button. **Continuous deployment** removes the button: every passing change goes to production automatically.",
    "This lesson treats a pipeline as what it really is, a small distributed workflow: a graph of jobs, artifacts that flow between them, and gates that decide whether the next environment receives the change.",
  ),
  analogy: md(
    "Think of a pharmaceutical batch. A batch is manufactured **once**, given a lot number, and then that exact lot is tested, inspected and shipped. Nobody re-manufactures the medicine at the pharmacy \"from the same recipe\" and assumes it is identical to the one that was tested. Quality gates (lab tests, inspector sign-off) stand between each stage, and a failed test stops the lot from moving on.",
    "In a pipeline, the image digest is the lot number, environments are the stages, and checks and approvals are the inspectors.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "Simulation (model) of a GitHub Actions workflow: `test` → `image` → `deploy-staging` → approval → `deploy-production`. Press play with the defaults and watch the same image tag (the commit SHA) reach staging and then production. Then make a unit test fail (every later job is skipped), switch the event to a pull request (only `test` runs), or make the staging smoke check fail and leave the reviewer pending (production stays on the old version).",
    ),
  },
  internals: md(
    "### A pipeline is a dependency graph",
    "A workflow is a set of **jobs**; each job is a list of steps that run on one runner. Jobs declare what they need (`needs:` in GitHub Actions, `needs`/stages in GitLab CI). The CI system starts every job whose needs have succeeded, runs independent jobs in parallel, and by default **skips** a job when anything it needs failed. That is how a failing unit test stops a deploy without any special code.",
    "### Stages and what they buy you",
    "- **Verify** (seconds to minutes): `go vet`, `go test -race`, linters, `govulncheck`. Fast feedback on every pull request.\n- **Build** (once per commit): compile and package the artifact, usually a container image, and push it to a registry. Record its **digest** (`sha256:...`), the content hash that uniquely identifies it.\n- **Deploy to staging** and run checks against a real environment: rollout status, smoke tests, maybe end-to-end tests.\n- **Gate**: automatic (checks passed, error rate fine) or manual (required reviewer). In GitHub Actions a job that references an `environment` waits for that environment's protection rules.\n- **Deploy to production**, then watch it (the next lesson covers how to limit the blast radius).",
    "### Build once, promote the artifact",
    "The artifact that reaches production must be **byte-for-byte the one you tested**. Rebuilding per environment can pick up a newer base image, a different dependency or a different compiler, so production would run something nobody tested. Configuration that differs per environment (URLs, credentials, replica counts) is injected at deploy time (env vars, ConfigMaps), never baked into separate builds.",
    "Tags such as `:latest` or `:staging` are **mutable** pointers: pushing again moves them. Deploy by an immutable reference, either the commit SHA as the tag (as long as nothing ever re-pushes it) or the digest `image@sha256:...`. Registries guarantee a digest always resolves to the same content, because the digest *is* the hash of the content.",
    "### Pull requests vs main",
    "Pull requests run the verify stage only: no images pushed, no environments touched, and no write tokens exposed to code from a fork. Pushes to `main` run the full pipeline. Use least-privilege `permissions:` per job (only the `image` job needs `packages: write`).",
  ),
  deepDive: md(
    "### Provenance: proving where an artifact came from",
    "Once artifacts flow automatically to production, the build system becomes an attack target: compromise it and you ship code that never went through review. Supply-chain frameworks such as **SLSA** describe levels of assurance: builds run on a hosted, isolated build service, and the build emits signed **provenance** (which source commit, which workflow, which builder produced which digest). The deploy side can then verify the signature and refuse images without valid provenance. Go itself helps: `go version -m ./server` prints the module versions and VCS revision embedded at build time.",
    "### Speed is a feature",
    "A pipeline that takes an hour gets bypassed. Keep the verify stage fast (cache modules and the build cache, run packages in parallel, split slow integration tests into a separate job), and keep the main branch always releasable. Trunk-based development with small changes and feature flags pairs naturally with CI: merges are small, so a failing pipeline points at one small change.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Build once, promote through environments',
        design: {
          nodes: [
            { id: 'dev', kind: 'client', label: 'Developer (git push)', x: 90, y: 300 },
            { id: 'ci', kind: 'worker', label: 'CI runners', x: 290, y: 300, config: { jobs: 'test, image, deploy-*', trigger: 'push to main / PR' } },
            { id: 'reg', kind: 'object-storage', label: 'Image registry', x: 500, y: 130, config: { artifact: 'hello@sha256:… (immutable)' } },
            { id: 'stg', kind: 'go-service', label: 'staging', x: 700, y: 300, replicas: 2, config: { gate: 'rollout status + smoke test' } },
            { id: 'prod', kind: 'go-service', label: 'production', x: 900, y: 300, replicas: 4, config: { gate: 'required reviewer' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics / alerts', x: 800, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'dev', to: 'ci', protocol: 'https', label: 'webhook' },
            { id: 'e2', from: 'ci', to: 'reg', protocol: 'https', label: 'push image once' },
            { id: 'e3', from: 'ci', to: 'stg', protocol: 'https', label: 'deploy digest' },
            { id: 'e4', from: 'stg', to: 'reg', protocol: 'https', label: 'pull' },
            { id: 'e5', from: 'ci', to: 'prod', protocol: 'https', label: 'deploy same digest' },
            { id: 'e6', from: 'prod', to: 'reg', protocol: 'https', label: 'pull' },
            { id: 'e7', from: 'prod', to: 'mon', protocol: 'otlp', async: true },
            { id: 'e8', from: 'stg', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1',
              name: 'One commit to production',
              steps: [
                { edge: 'e1', note: 'A merge to main triggers the workflow.' },
                { edge: 'e2', note: 'Tests passed; the image is built and pushed exactly once.' },
                { edge: 'e3', note: 'Staging is told to run that digest.' },
                { edge: 'e4', note: 'Nodes pull the image by digest.' },
                { edge: 'e5', note: 'After smoke checks and approval, production gets the same digest: nothing is rebuilt.' },
                { edge: 'e6' },
                { edge: 'e7', note: 'Metrics after the deploy decide whether to keep it or roll back.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The registry is the hand-off point between \"build\" and \"deploy\". Environments differ only in configuration and in the gate in front of them; the artifact is the same everywhere. Monitoring closes the loop: a deploy is not done when the rollout finishes, but when the metrics say it is healthy.",
    ),
  },
  tradeoffs: md(
    "### Continuous delivery vs continuous deployment",
    "- **Continuous delivery** (a human presses the button): fits regulated environments, products with release coordination (mobile apps, on-premises software), or teams whose automated checks do not yet catch enough. Cost: changes queue up between releases, so each release is bigger and harder to debug.\n- **Continuous deployment** (every green build ships): smallest possible changes, fastest feedback, no release ceremony. It needs strong automated tests, progressive rollout with automatic rollback, and feature flags to decouple *deploying* code from *releasing* a feature. Without those, it just ships bugs faster.",
    "### Where checks run",
    "Every check in the pipeline adds latency to every change. Put cheap, high-signal checks (vet, unit tests, vulnerability scan) first and on every PR; run slow end-to-end suites after the image is built, in parallel, or nightly. A flaky test that fails 2% of the time will fail a pipeline with 30 such tests almost half the time (1 − 0.98³⁰ ≈ 45%): fix or quarantine flaky tests, because people learn to click \"re-run\" and stop trusting red.",
    "### Push-based vs pull-based deploys",
    "The pipeline above **pushes** to the cluster, so CI holds cluster credentials. The alternative is **GitOps**: CI only updates a Git repository with the new digest, and an agent inside the cluster pulls and applies it (lesson b6-iac-gitops). Push is simpler to start with; pull keeps production credentials out of CI and makes drift visible.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `== push, tests pass ==
test               success
  built sha256:169b4d1594ae
image              success
  deploy sha256:169b4d1594ae to staging
deploy-staging     success
  deploy sha256:169b4d1594ae to production
deploy-production  success
== push, a test fails ==
test               failure
image              skipped
deploy-staging     skipped
deploy-production  skipped
deployed anywhere: false`,
  },
  walkthrough: [
    { lines: [8, 16], text: "A pipeline in miniature. A `Job` has a name, the jobs it `Needs`, and work to do. The `Artifact` is shared state between jobs, like the registry: one job writes the digest, later jobs only read it." },
    { lines: [18, 26], text: "The scheduler loops until every job has a status. Jobs that already have one are skipped over, exactly as a CI system only considers jobs that have not run yet." },
    { lines: [27, 35], text: "For each pending job, look at its needs: if any need has no status yet, the job is not ready; if any need failed or was skipped, this job must be skipped too. This is the default `needs:` semantics in GitHub Actions." },
    { lines: [36, 48], text: "Skip, wait, or run. A job that runs records `success` or `failure`. Real CI runs ready jobs in parallel on separate runners; running them one at a time here keeps the output deterministic." },
    { lines: [53, 59], text: "Deploy jobs never build anything: they deploy whatever digest the `image` job recorded. The environment is a parameter, the artifact is not." },
    { lines: [67, 72], text: "The image is built once and identified by a content hash (shortened to 12 hex digits here for display). Because the digest is derived from the bytes, the same digest in staging and production means the same build." },
    { lines: [78, 84], text: "Run twice. With passing tests, the same digest goes to staging and then production. With a failing test, `image` and both deploys are skipped: a red pipeline deploys nothing." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    instructions: md(
      "**In the simulation:**",
      "1. Tick \"staging smoke check fails\" and play. Staging now runs the broken build, but `deploy-production` never starts: production stays on the old SHA. That is the purpose of a staging gate.\n2. Set the production reviewer to \"hasn't looked yet\". The run pauses at the environment gate; nothing reaches production until someone approves.",
      "**In the Go example (real execution):**",
      "1. Change the `deploy-production` job on line 74 to need `\"test\"` instead of `\"deploy-staging\"`, and run with passing tests. The output does not change at all, yet the gate is gone. To see it, also make staging fail: in `deploy`, return `fmt.Errorf(\"smoke check failed\")` when `env == \"staging\"`. Now `deploy-staging` reports `failure` and production is still deployed. (A real CI system would also start production in parallel with staging.) A wrong `needs:` edge silently removes a gate.\n2. Now also move the digest computation from the `image` job into `deploy` (build inside each deploy job, with a different input string per environment). The two environments print different digests: you have rebuilt per environment and production is no longer what staging tested.",
      "Why: the safety of a pipeline is in its graph (which gates precede production) and in its artifact identity (one digest from build to production). Both are easy to break with a one-line change, so review pipeline files as carefully as code.",
    ),
  },
  production: md(
    "### A complete workflow for a Go service",
    fence(workflow, 'yaml'),
    "- `needs:` chains the jobs; `if: github.event_name == 'push'` keeps pull requests to the test job.\n- `permissions:` defaults to read-only; only `image` can write packages.\n- The image tag is the commit SHA (`github.sha`) and every deploy uses it, so staging and production run the same build. Pinning by digest is stricter still.\n- `environment: production` with required reviewers makes the job wait for approval; environment secrets (cluster credentials) are only released to jobs that pass the protection rules.\n- `kubectl rollout status` fails the job if the rollout does not complete in time, which turns a stuck rollout into a red pipeline.",
    "### Operating a pipeline",
    "- **Measure it**: deployment frequency, lead time for changes, change failure rate and time to restore (the DORA metrics) tell you whether the pipeline helps or hinders.\n- **Rollback path**: know how to deploy the previous digest quickly (`kubectl rollout undo`, or re-run the pipeline for the old commit). Practise it.\n- **Secrets**: never echo secrets; prefer short-lived credentials via OIDC federation to your cloud over long-lived keys stored in CI.\n- **Pin third-party actions** to a version you trust (or a full commit SHA for stronger guarantees), since an action runs with the job's token.",
  ),
  mistakes: [
    {
      title: 'Rebuilding the image for each environment',
      wrong: `deploy-production:
  steps:
    - run: docker build -t hello:prod .
    - run: docker push hello:prod
    - run: kubectl set image deployment/hello hello=hello:prod`,
      right: `deploy-production:
  needs: deploy-staging
  steps:
    - run: kubectl set image deployment/hello hello=ghcr.io/example/hello:\${{ github.sha }}`,
      explanation: "A second build can differ from the tested one: a newer base image, a different dependency resolution, different build flags. Production then runs an artifact that was never tested. Build once, push once, and deploy the same reference everywhere; vary only configuration.",
    },
    {
      title: 'Deploying a mutable tag',
      wrong: `kubectl set image deployment/hello hello=ghcr.io/example/hello:latest`,
      right: `kubectl set image deployment/hello hello=ghcr.io/example/hello@sha256:<digest>`,
      explanation: "`:latest` points at whatever was pushed last. Two deploys of \"latest\" minutes apart can run different code, nodes that pulled at different times can run different versions, and a rollback to \"latest\" means nothing. Deploy by digest or by a tag that is never re-pushed (the commit SHA).",
    },
    {
      title: 'Gates that do not actually gate',
      wrong: `deploy-production:
  needs: image          # not deploy-staging
  environment: production`,
      right: `deploy-production:
  needs: deploy-staging
  environment: production`,
      explanation: "If production only needs the build, it runs in parallel with staging and the staging checks no longer protect anything. Draw the job graph and check that every path to production goes through the checks you think it does.",
    },
    {
      title: 'Living with flaky tests',
      explanation: "When a pipeline fails randomly, people re-run it until it is green and stop reading failures, and real regressions slip through. Track flaky tests, quarantine them into a separate non-blocking job with an owner, and fix the cause (usually timing, shared state or test order). In Go, `go test -count=1 -shuffle=on` and `-race` help reveal order dependence and races.",
    },
  ],
  bestPractices: [
    "Merge small changes to main often; keep main always releasable.",
    "Run fast verification (vet, tests with -race, govulncheck) on every pull request, with read-only permissions.",
    "Build the artifact once per commit, identify it by digest or an immutable tag, and promote that exact artifact through every environment.",
    "Put a gate (automatic checks and, where needed, required reviewers) in front of each environment, and make `rollout status` and smoke tests fail the job.",
    "Keep per-environment differences in configuration, not in the build.",
    "Measure lead time and change failure rate, and practise rollback.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Every commit that passes the pipeline is automatically deployed to production with no human approval. What is this called?",
      options: ['Continuous integration', 'Continuous delivery', 'Continuous deployment', 'Blue-green deployment'],
      answer: 2,
      explanation: "Continuous **deployment** ships every passing change automatically. Continuous **delivery** makes every passing change *deployable*, but a human decides when. Continuous integration is the practice of merging and verifying changes frequently; blue-green is a release strategy.",
    },
    {
      kind: 'predict',
      prompt: "A team \"promotes what was tested\" by deploying the `latest` tag. What does this model of the registry print?",
      code: `package main

import "fmt"

func main() {
	registry := map[string]string{} // tag -> digest

	// Commit A is built and pushed as :latest, then deployed to staging.
	registry["latest"] = "sha256:aaa"
	staging := registry["latest"]

	// While staging is being tested, commit B is merged and pushed.
	registry["latest"] = "sha256:bbb"

	// "Promote what we tested" by tag:
	production := registry["latest"]

	fmt.Println("staging:   ", staging)
	fmt.Println("production:", production)
	fmt.Println("same build:", staging == production)
}`,
      answer: `staging:    sha256:aaa
production: sha256:bbb
same build: false`,
      explanation: "A tag is a mutable pointer; the push for commit B moved it. Production received B, which was never tested in staging. Promoting by digest (or by a tag that is never overwritten) makes the reference immutable.",
    },
    {
      kind: 'findbug',
      prompt: "This workflow is meant to deploy to production only after the staging smoke test passes. Which line defeats that?",
      code: `jobs:
  image:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - run: make push-image
  deploy-staging:
    needs: image
    runs-on: ubuntu-latest
    steps:
      - run: make deploy ENV=staging && make smoke ENV=staging
  deploy-production:
    needs: image
    environment: production
    runs-on: ubuntu-latest
    steps:
      - run: make deploy ENV=production`,
      bugLines: [13],
      explanation: "`deploy-production` needs only `image`, so it starts in parallel with `deploy-staging` and does not wait for the smoke test. It must be `needs: deploy-staging`.",
    },
    {
      kind: 'mcq',
      prompt: "Why do pull-request runs usually stop after the test job?",
      options: [
        'Building images is not possible on pull requests',
        'To give fast feedback without publishing artifacts, touching environments, or exposing write credentials to unmerged (possibly forked) code',
        'Because GitHub Actions cannot run deploy jobs on pull requests',
        'Because tests are not needed after merging',
      ],
      answer: 1,
      explanation: "Nothing technically prevents building on a PR (many teams build but do not push). The reason is risk and speed: unmerged code, possibly from a fork, should not get registry write access or deploy to shared environments.",
    },
  ],
  exercises: [
    {
      id: 'b6-cicd-ex1',
      title: 'Order pipeline jobs by their needs',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "A CI system must decide which jobs can run, and in what order. Implement `Order(needs)` where `needs` maps every job to the jobs it needs:",
        "- return all jobs so that each comes after every job it needs (a topological order);\n- when several jobs are ready at once, take the alphabetically smallest first, so the result is deterministic;\n- return an error wrapping `ErrUnknownJob` if a job needs a job that is not in the map;\n- return `ErrCycle` if the needs form a cycle (including a job needing itself).",
      ),
      starter: orderStarter,
      solution: orderSolution,
      hints: [
        "Kahn's algorithm: count each job's unmet needs, and keep a list of jobs whose count is 0.",
        "Also build the reverse map (job → jobs that need it) so you can decrement counts when a job is taken.",
        "Sort the ready list before each pick. If you took fewer jobs than there are in the map, the rest are on a cycle.",
      ],
      check: { type: 'test', testCode: orderTest },
      expectedOutputDescription: "`go test` passes `TestOrderPipeline`, `TestOrderTiesAreAlphabetical`, `TestOrderEmpty` and `TestOrderErrors`.",
    },
    {
      id: 'b6-cicd-ex2',
      title: 'Promotion gate',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Promotion means: an artifact may enter a stage only if it passed the stage before. Implement `CanPromote(history, digest, target)` for the stages `build → staging → production`:",
        "- `target` must be `staging` or `production`; otherwise return an error wrapping `ErrUnknownEnv` (you cannot promote *into* `build`);\n- find the **most recent** event for `digest` in the previous stage (history is chronological); if there is none, or it did not pass, return an error wrapping `ErrNotVerified`;\n- otherwise return `nil`.",
      ),
      starter: promoteStarter,
      solution: promoteSolution,
      hints: [
        "Find the index of `target` in `Stages`; index 0 (`build`) or not found are both unknown targets.",
        "Scan the whole history and remember the last matching event's `Passed`, so a later failure overrides an earlier success (and vice versa).",
      ],
      check: { type: 'test', testCode: promoteTest },
      expectedOutputDescription: "`go test` passes `TestCanPromote` and `TestRecoveryAfterFailure`.",
    },
  ],
  realWorld: md(
    "- **CI as a practice**: Martin Fowler's article on continuous integration describes the core habits (everyone commits to mainline daily, every commit triggers a self-testing build, fix broken builds immediately), and his bliki entry on continuous delivery separates delivery from deployment as used above.\n- **GitHub Actions**: the workflow syntax reference documents `needs`, `if`, `permissions` and job skipping; the deployments and environments reference documents environment protection rules such as required reviewers and environment-scoped secrets.\n- **Measuring delivery**: the DORA research program (dora.dev) popularized four delivery metrics (deployment frequency, lead time for changes, change failure rate, time to restore service) and reports that speed and stability go together rather than trade off.\n- **Supply chain**: SLSA (slsa.dev) defines build provenance and build-platform requirements; it is a common target for teams hardening the build-to-deploy path.",
  ),
  goConnection: {
    lessons: ['l7-cicd-pipeline', 'l7-cicd-delivery', 'l7-github-actions-ci', 'l7-github-actions-release', 'l7-govulncheck', 'l7-docker-multistage'],
    note: md(
      "The example and exercises are graph and bookkeeping code: maps, slices, `slices.Sort` for determinism, and sentinel errors wrapped with `%w`. The Go track's Level 7 builds the real thing for a Go service: a GitHub Actions workflow running `go vet`, `go test -race` and `govulncheck`, a multi-stage image build, and a release workflow.",
    ),
  },
  summary: [
    'CI verifies every small merge automatically; continuous delivery keeps every passing build deployable; continuous deployment ships it automatically.',
    'A pipeline is a dependency graph of jobs: a failed need skips everything after it, and the graph decides which gates protect production.',
    'Build once, then promote the same artifact, identified by digest or an immutable tag, through every environment.',
    'Mutable tags like :latest break promotion and rollback; per-environment differences belong in configuration.',
    'Pull requests get fast, read-only checks; deploys use least-privilege credentials and environment gates.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: Continuous Integration', url: 'https://martinfowler.com/articles/continuousIntegration.html', kind: 'blog' },
    { title: 'Martin Fowler: Continuous Delivery', url: 'https://martinfowler.com/bliki/ContinuousDelivery.html', kind: 'blog' },
    { title: 'GitHub Actions: workflow syntax', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax', kind: 'official' },
    { title: 'GitHub Actions: deployments and environments', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments', kind: 'official' },
    { title: 'DORA: software delivery performance metrics', url: 'https://dora.dev/guides/dora-metrics-four-keys/', kind: 'official' },
    { title: 'SLSA specification', url: 'https://slsa.dev/spec/v1.0/', kind: 'spec' },
  ],
  thinking: {
    model:
      'A pipeline is a factory line that should produce exactly one artifact per change and then move that same sealed box from environment to environment. If what reaches production was built differently from what was tested, the tests were about something else.',
    questions: [
      'Is the artifact built once and promoted, or rebuilt per environment?',
      'How is the artifact identified: an immutable digest or a tag that can move?',
      'Which jobs really block a deploy if they fail?',
      'How long from merge to production, and where is the slowest step?',
      'What credentials does each stage hold, and what can a pull request from a fork do with them?',
    ],
    approach: [
      'Draw the pipeline as a graph and mark which jobs are required gates for each environment.',
      'Build once, record the digest, and promote that digest; keep environment differences in configuration.',
      'Run fast checks (lint, unit tests, vet) on every pull request with read-only credentials.',
      'Gate production with environment protections and least-privilege deploy credentials.',
      'Track pipeline time and flake rate; quarantine and fix flaky tests instead of retrying them blindly.',
    ],
    rulesOfThumb: [
      'One build, many deploys.',
      'A gate that can be skipped or ignored is decoration.',
      'Keep the main feedback loop under ten minutes or people stop waiting for it.',
      'Flaky tests teach people to ignore red builds; treat them as bugs.',
    ],
    misconceptions: [
      {
        myth: 'Continuous deployment means no human ever approves anything.',
        reality: 'It means every passing change ships automatically; approval moves to code review and the quality of the gates.',
      },
      {
        myth: 'Rebuilding for production with the same commit gives the same artifact.',
        reality: 'Dependencies, base images and build tools can change between builds; only the same digest is the same artifact.',
      },
    ],
    models: ['short-feedback-loops', 'reversible-decisions', 'invariants-first'],
  },
}
