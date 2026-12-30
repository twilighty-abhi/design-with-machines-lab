import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-cicd-delivery',
  moduleId: 'l7-m19-ci-cd',
  title: 'From build to release',
  minutes: 12,
  objectives: [
    'Build an artifact once and promote the same bytes through every environment',
    'Version artifacts with semver tags and commit SHAs, and deploy by immutable digest',
    'Read version and VCS information from a Go binary with runtime/debug',
    'Distinguish continuous delivery from continuous deployment, and plan for rollback',
  ],
  skills: ['production'],
  intro: md(
    "CI answers \"is this change good?\". **Delivery** answers \"how does a good change reach production, and how do we know exactly what is running?\" The core rule is simple: **build once, deploy many**. The pipeline produces one versioned artifact (a container image) and that exact artifact moves from staging to production. Only configuration differs between environments.",
    "If you rebuild for each environment, production runs bytes that were never tested; a dependency or base image can change between builds. If you deploy mutable tags like `latest`, you can't say what is running or roll back reliably. Go helps on the traceability side: since Go 1.18 every binary carries its module versions and VCS revision, and since Go 1.24 `go build` stamps the main module's version from the Git tag.",
  ),
  analogy: md(
    "A pharmacy batch. A batch of tablets is manufactured once, gets a batch number, is tested, and that **same batch** is shipped to hospitals. Nobody re-manufactures it at each hospital \"from the same recipe\". If there's a problem, the batch number tells you exactly which shelves to clear (rollback) and which recipe and ingredients produced it (the commit and dependency versions in the build info).",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "Follow one commit through the pipeline. CI builds and tests it once and pushes an image identified by its digest. Delivery then **promotes** that digest: first to staging, then (automatically or after approval) to production. Nothing is rebuilt along the way.",
    ),
  },
  internals: md(
    "### Tags, digests and versions",
    "An image **digest** (`sha256:...`) is the hash of the image manifest: immutable and content-addressed. A **tag** (`1.4.2`, `latest`) is a movable pointer to a digest. Push tags for humans (`1.4.2`, `1.4`, `sha-3ed2c9f`) but have deployments reference the digest, or at least an immutable version tag that you never overwrite.",
    "Version scheme: release from Git tags following semantic versioning (`v1.4.2`), and include the commit SHA for builds between releases. The Go module version comes from the same tag.",
    "### What the Go binary knows about itself",
    "`runtime/debug.ReadBuildInfo()` returns the build information embedded by the linker: the Go version, the main module path and version, every dependency module with its version and checksum, and build settings. When built inside a VCS checkout (and `-buildvcs` isn't off), the settings include `vcs`, `vcs.revision`, `vcs.time` and `vcs.modified`. Since Go 1.24 the main module's version is derived from the Git tag (`v1.4.2`), a pseudo-version for untagged commits, with `+dirty` appended for uncommitted changes. Outside a VCS checkout it is `(devel)`.",
    "Two consequences: a Docker build that excludes `.git` from the context produces no VCS info (pass the version with `-ldflags -X` instead, as in the multi-stage lesson), and `go version -m <binary>` or `govulncheck -mode binary` can tell you exactly which dependency versions a deployed binary contains.",
    "### Delivery vs deployment",
    "**Continuous delivery**: every change that passes the pipeline is *releasable*, and deploying is a button press or an approved PR. **Continuous deployment**: every change that passes is deployed to production automatically. Deployment needs strong automated tests, progressive rollout (canary, automatic rollback on error-rate alerts) and backward-compatible database migrations. Delivery is the right default for most teams; deployment is a goal to grow into.",
  ),
  deepDive: md(
    "### Promotion with GitOps",
    "A common setup keeps per-environment manifests in Git. CI pushes the image and opens (or auto-merges) a PR that changes one line; a controller such as Argo CD or Flux applies it to the cluster:",
    fence(`# environments/staging/kustomization.yaml
images:
  - name: registry.example.com/orders-api
    newTag: 1.4.2
    digest: sha256:9b2f...e41c   # the digest CI pushed`, 'yaml'),
    "Promoting to production is the same change in `environments/production/`, with the **same digest**. Rolling back is reverting that commit. Git history becomes the deployment log.",
    "### Rollbacks and migrations",
    "A rollback only works if the previous version can run against the current database. Use the expand/contract pattern: first deploy a migration that only **adds** (new nullable column, new table), then code that uses it, and only in a later release remove the old column. Never ship a migration and the code that depends on it in a way that makes the previous release crash.",
    "### Recorded build info",
    "Captured locally with Go 1.27.5 from a module tagged `v1.4.2`, built with `CGO_ENABLED=0 go build ./cmd/api`. After editing a file and rebuilding without committing, the last line becomes `vcs.modified=true` and the main module version becomes `v1.4.2+dirty`.",
    fence(`$ go version -m ./api
./api: go1.27.5
	path	example.com/shop/cmd/api
	mod	example.com/shop	v1.4.2
	build	-buildmode=exe
	build	-compiler=gc
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1
	build	vcs=git
	build	vcs.revision=3ed2c9f3cd6adab3bad4c75acd03b5658f1903a9
	build	vcs.time=2026-12-23T08:03:40Z
	build	vcs.modified=false`, 'text'),
    "Expose this at run time: log it at startup, export it as a metric label (`build_info{version=\"v1.4.2\",revision=\"3ed2c9f\"} 1`), and return it from a `-version` flag or `/version` endpoint on the internal port.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime/debug"
)

// Recorded with: go version -m ./api (Go 1.27.5, built from tag v1.4.2).
const recorded = \`go	go1.27.5
path	example.com/shop/cmd/api
mod	example.com/shop	v1.4.2	
build	-buildmode=exe
build	-compiler=gc
build	CGO_ENABLED=0
build	GOARCH=amd64
build	GOOS=linux
build	GOAMD64=v1
build	vcs=git
build	vcs.revision=3ed2c9f3cd6adab3bad4c75acd03b5658f1903a9
build	vcs.time=2026-12-23T08:03:40Z
build	vcs.modified=false
\`

func setting(bi *debug.BuildInfo, key string) string {
	for _, s := range bi.Settings {
		if s.Key == key {
			return s.Value
		}
	}
	return ""
}

func main() {
	bi, err := debug.ParseBuildInfo(recorded)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println("module: ", bi.Main.Path, bi.Main.Version)
	fmt.Println("commit: ", setting(bi, "vcs.revision")[:12])
	fmt.Println("built:  ", setting(bi, "vcs.time"))
	fmt.Println("dirty:  ", setting(bi, "vcs.modified"))
	fmt.Println("target: ", setting(bi, "GOOS")+"/"+setting(bi, "GOARCH"))

	// The same API on the running binary:
	if self, ok := debug.ReadBuildInfo(); ok {
		fmt.Println("this binary was built with", self.GoVersion)
	}
}`,
    expectedOutput: `module:  example.com/shop v1.4.2
commit:  3ed2c9f3cd6a
built:   2026-12-23T08:03:40Z
dirty:   false
target:  linux/amd64
this binary was built with go1.27.5`,
  },
  walkthrough: [
    { lines: [8, 22], text: "The text format of `go version -m` (and of `BuildInfo.String()`): tab-separated `go`, `path`, `mod`, `dep` and `build` lines. This copy was recorded from a real build; `debug.ParseBuildInfo` turns it back into a `*debug.BuildInfo`." },
    { lines: [24, 31], text: "Build settings are a slice of key/value pairs, not a map, so a small lookup helper is handy." },
    { lines: [34, 43], text: "`Main.Version` came from the Git tag (Go 1.24+). The revision is shortened to 12 characters for display; `vcs.modified=false` proves the binary was built from a clean checkout of that commit." },
    { lines: [45, 48], text: "In a service you would call `debug.ReadBuildInfo()` on the running binary instead. It returns `ok == false` only for binaries built without module support. Here we print just the Go version, because module path and VCS details depend on how the sandbox built this program." },
  ],
  mistakes: [
    {
      title: 'Rebuilding the image for each environment',
      wrong: `deploy-staging:    docker build -t api:staging . && deploy api:staging
deploy-production: docker build -t api:prod . && deploy api:prod`,
      right: `build:   docker build -t api:1.4.2 . && push  # once
staging: deploy api@sha256:<digest>
prod:    deploy api@sha256:<digest>              # same digest`,
      explanation: "The production build can pull a newer base image or module proxy result than the one you tested, so production runs untested bytes. Build once, then promote the digest.",
    },
    {
      title: 'Deploying a mutable tag',
      wrong: `image: registry.example.com/orders-api:latest`,
      right: `image: registry.example.com/orders-api:1.4.2@sha256:9b2f...e41c`,
      explanation: "With `latest`, two pods of the same Deployment can run different code (pulled at different times), a node restart can silently upgrade you, and \"roll back to the previous version\" is undefined. Pin a version tag and, ideally, the digest.",
    },
    {
      title: 'Baking environment config into the image',
      wrong: `COPY config/production.yaml /etc/api/config.yaml`,
      right: `# image contains no env-specific config;
# staging and prod inject env vars / mounted ConfigMaps`,
      explanation: "If the image contains production settings, the staging image can't be the production image, and promotion breaks. Keep the artifact environment-agnostic; config comes from the platform at run time.",
    },
    {
      title: 'No way to tell what is running',
      explanation: "If a binary doesn't report its version and commit, an incident starts with archaeology. Stamp or read the version (`-ldflags -X`, `debug.ReadBuildInfo`), log it at startup, export it as a `build_info` metric, and label images with the source revision (for example the OCI label `org.opencontainers.image.revision`).",
    },
  ],
  bestPractices: [
    "Build once per commit; promote the same image digest through every environment.",
    "Tag images with the semver release and the short commit SHA; deploy by digest or immutable tag.",
    "Make every binary self-describing: version, commit and Go version in logs, metrics and a -version flag.",
    "Keep images environment-agnostic; inject configuration at deploy time.",
    "Design migrations with expand/contract so the previous release can always be rolled back to.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is the main reason to promote the same image digest rather than rebuild per environment?',
      options: [
        'Building is expensive in CI minutes',
        'Production then runs exactly the bytes that were tested in staging',
        'Registries charge per tag',
        'Kubernetes cannot pull tags',
      ],
      answer: 1,
      explanation: "Rebuilding can change base images and dependencies between environments. Cost savings are a bonus; reproducibility is the point.",
    },
    {
      kind: 'mcq',
      prompt: 'A binary built by Go 1.27 inside a Git checkout at tag `v2.0.0`, with one uncommitted change, reports which `Main.Version`?',
      options: ['(devel)', 'v2.0.0', 'v2.0.0+dirty', 'v2.0.1-0.20261223...'],
      answer: 2,
      explanation: "Since Go 1.24, `go build` stamps the main module version from the VCS tag and appends `+dirty` when the working tree has uncommitted changes.",
    },
    {
      kind: 'predict',
      prompt: '`debug.ParseBuildInfo` reads build info in the `go version -m` text format. What is printed?',
      code: `package main

import (
	"fmt"
	"runtime/debug"
)

func main() {
	bi, err := debug.ParseBuildInfo("go\\tgo1.27.5\\npath\\texample.com/api\\nmod\\texample.com/api\\t(devel)\\t\\nbuild\\tvcs.modified=true\\n")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	fmt.Printf("%q %s %d %s\\n", bi.GoVersion, bi.Main.Version, len(bi.Settings), bi.Settings[0].Value)
}`,
      answer: `"" (devel) 1 true`,
      explanation: "Surprise: `ParseBuildInfo` deliberately leaves `GoVersion` empty (its documentation says so), even though the text has a `go` line; only `ReadBuildInfo` fills it in. The `mod` line sets `Main` (version `(devel)`, as for a build outside a tagged checkout), and the single `build` line becomes one setting with key `vcs.modified` and value `true`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement describes continuous delivery (as opposed to continuous deployment)?',
      options: [
        'Every passing change is deployed to production automatically',
        'Every passing change is releasable, and production deploys are a deliberate, low-effort step',
        'Releases happen on a fixed monthly schedule',
        'Only hotfixes go through the pipeline',
      ],
      answer: 1,
      explanation: "Delivery keeps main always releasable and makes deploying routine; deployment removes the manual step entirely.",
    },
  ],
  exercises: [
    {
      id: 'l7-cicd-delivery-ex1',
      title: 'Pick the best version label',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `versionString(bi, ldflagsVersion)`, which chooses the label a service logs and exports:",
        "1. `ldflagsVersion` (set with `-ldflags -X`), unless it is `\"\"` or `\"dev\"`.\n2. Otherwise `bi.Main.Version`, unless it is `\"\"` or `\"(devel)\"`.\n3. Otherwise the `vcs.revision` setting, shortened to its first 12 characters, with `-dirty` appended when `vcs.modified` is `\"true\"`.\n4. Otherwise (including `bi == nil`) `\"unknown\"`.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime/debug"
)

// versionString picks the best version label for logs, metrics and -version.
func versionString(bi *debug.BuildInfo, ldflagsVersion string) string {
	// TODO: ldflags version (unless "" or "dev"), then bi.Main.Version
	// (unless "" or "(devel)"), then the VCS revision, then "unknown".
	return ldflagsVersion
}

func main() {
	bi := &debug.BuildInfo{
		Main: debug.Module{Path: "example.com/shop", Version: "(devel)"},
		Settings: []debug.BuildSetting{
			{Key: "vcs.revision", Value: "3ed2c9f3cd6adab3bad4c75acd03b5658f1903a9"},
			{Key: "vcs.modified", Value: "true"},
		},
	}
	fmt.Println(versionString(bi, "dev"))
	fmt.Println(versionString(bi, "1.4.2"))
}`,
      solution: `package main

import (
	"fmt"
	"runtime/debug"
)

// versionString picks the best version label for logs, metrics and -version.
func versionString(bi *debug.BuildInfo, ldflagsVersion string) string {
	if ldflagsVersion != "" && ldflagsVersion != "dev" {
		return ldflagsVersion
	}
	if bi == nil {
		return "unknown"
	}
	if v := bi.Main.Version; v != "" && v != "(devel)" {
		return v
	}
	var rev string
	dirty := false
	for _, s := range bi.Settings {
		switch s.Key {
		case "vcs.revision":
			rev = s.Value
		case "vcs.modified":
			dirty = s.Value == "true"
		}
	}
	if rev == "" {
		return "unknown"
	}
	if len(rev) > 12 {
		rev = rev[:12]
	}
	if dirty {
		rev += "-dirty"
	}
	return rev
}

func main() {
	bi := &debug.BuildInfo{
		Main: debug.Module{Path: "example.com/shop", Version: "(devel)"},
		Settings: []debug.BuildSetting{
			{Key: "vcs.revision", Value: "3ed2c9f3cd6adab3bad4c75acd03b5658f1903a9"},
			{Key: "vcs.modified", Value: "true"},
		},
	}
	fmt.Println(versionString(bi, "dev"))
	fmt.Println(versionString(bi, "1.4.2"))
}`,
      hints: [
        "Handle `bi == nil` before touching `bi.Main`; `debug.ReadBuildInfo` can return `nil, false`.",
        "Loop over `bi.Settings` once, remembering `vcs.revision` and whether `vcs.modified` is `\"true\"`.",
        "Only slice the revision when `len(rev) > 12`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"runtime/debug"
	"testing"
)

func info(mainVersion string, settings ...string) *debug.BuildInfo {
	bi := &debug.BuildInfo{Main: debug.Module{Path: "example.com/shop", Version: mainVersion}}
	for i := 0; i+1 < len(settings); i += 2 {
		bi.Settings = append(bi.Settings, debug.BuildSetting{Key: settings[i], Value: settings[i+1]})
	}
	return bi
}

const rev = "3ed2c9f3cd6adab3bad4c75acd03b5658f1903a9"

func TestVersionString(t *testing.T) {
	tests := []struct {
		name string
		bi   *debug.BuildInfo
		ld   string
		want string
	}{
		{"ldflags wins", info("v1.4.2", "vcs.revision", rev), "1.5.0-rc.1", "1.5.0-rc.1"},
		{"dev ldflags ignored", info("v1.4.2"), "dev", "v1.4.2"},
		{"empty ldflags ignored", info("v1.4.2+dirty"), "", "v1.4.2+dirty"},
		{"devel falls back to vcs", info("(devel)", "vcs.revision", rev, "vcs.modified", "false"), "dev", "3ed2c9f3cd6a"},
		{"dirty tree", info("(devel)", "vcs.revision", rev, "vcs.modified", "true"), "", "3ed2c9f3cd6a-dirty"},
		{"short revision kept whole", info("", "vcs.revision", "abc123"), "", "abc123"},
		{"nothing known", info("(devel)", "GOOS", "linux"), "dev", "unknown"},
		{"no build info", nil, "", "unknown"},
	}
	for _, tt := range tests {
		if got := versionString(tt.bi, tt.ld); got != tt.want {
			t.Errorf("%s: got %q, want %q", tt.name, got, tt.want)
		}
	}
}` },
      expectedOutputDescription: '`TestVersionString` passes all eight cases.',
    },
  ],
  summary: [
    'Build once, promote the same artifact (by digest) through every environment; only config differs.',
    'Tags are movable pointers, digests are immutable; deploy by digest or an immutable version tag.',
    'Go binaries embed their Go version, module versions and VCS revision; read them with debug.ReadBuildInfo or go version -m.',
    'Continuous delivery keeps every change releasable; continuous deployment also ships it automatically.',
    'Rollback needs backward-compatible migrations (expand/contract) and a record of what was deployed.',
  ],
  furtherReading: [
    { title: 'Package runtime/debug: BuildInfo', url: 'https://pkg.go.dev/runtime/debug#BuildInfo', kind: 'package' },
    { title: 'Go 1.24 release notes: go command (VCS version stamping)', url: 'https://go.dev/doc/go1.24#go-command', kind: 'official' },
    { title: 'Semantic Versioning 2.0.0', url: 'https://semver.org/', kind: 'spec' },
    { title: 'Docker CLI: docker image pull (pulling by digest)', url: 'https://docs.docker.com/reference/cli/docker/image/pull/', kind: 'official' },
    { title: 'OpenGitOps principles', url: 'https://opengitops.dev/', kind: 'official' },
  ],
  glossary: ['go-build', 'sd-cd', 'sd-image-digest', 'build-info', 'sd-build-release-run', 'sd-gitops', 'ldflags-x'],
  thinking: {
    model:
      'The artifact is a sealed package with a serial number. You test the sealed package, then move that same package from staging to production; only the address label (configuration) changes. Rebuild it, or point at it with a movable tag, and you no longer know what you tested or what is running.',
    questions: [
      'Is the artifact built once, and is that exact artifact what reaches production?',
      'Is production pointed at an immutable digest or version, or at a tag that can move?',
      'Which settings differ between environments, and do they live outside the image?',
      'Can I ask a running instance which commit and module versions it was built from?',
      'If this release is bad, what is the rollback, and will the database still work with the old version?',
    ],
    approach: [
      'Build and push once per commit, and record the digest.',
      'Promote by changing a reference to that digest (a manifest in Git, a deploy record), never by rebuilding.',
      'Inject environment config at deploy time through env vars, files or a config service.',
      'Expose version and VCS details from `debug.ReadBuildInfo` on an endpoint and in startup logs.',
      'Keep migrations backward compatible so rolling back the artifact is always safe.',
    ],
    rulesOfThumb: [
      'If the staging and production images have different digests, you are not testing what you ship.',
      'Tags are for humans, digests are for machines; deploy by digest.',
      'A rollback you have never rehearsed is a hope, not a plan.',
    ],
    misconceptions: [
      {
        myth: 'Rebuilding from the same commit gives the same image.',
        reality: 'Base images, module proxies and toolchains can change between builds; only promoting the same bytes guarantees it.',
      },
      {
        myth: 'Continuous delivery and continuous deployment are the same thing.',
        reality: 'Delivery keeps every change releasable, with a person deciding when to ship; deployment ships every passing change automatically.',
      },
    ],
    models: ['reversible-decisions', 'data-outlives-code'],
  },
}
