import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-docker-multistage',
  moduleId: 'l7-m16-docker',
  title: 'Multi-stage builds',
  minutes: 14,
  objectives: [
    'Write a multi-stage Dockerfile that builds in a golang image and ships only the binary',
    'Use BuildKit cache mounts for the module cache and the build cache',
    'Cross-compile for several platforms with BUILDPLATFORM, TARGETOS and TARGETARCH instead of emulation',
    'Stamp a version into the binary with -ldflags -X and expose it with a -version flag',
  ],
  skills: ['production', 'cloud'],
  intro: md(
    "The single-stage Dockerfile from the previous lesson ships the Go toolchain, your source code and the module cache to production: hundreds of megabytes that the running service never uses, and a lot of extra software for scanners to flag and attackers to use.",
    "A **multi-stage build** has several `FROM` lines in one Dockerfile. Earlier stages build things; the final stage starts from a tiny base image and `COPY --from` picks only the artifacts it needs. For Go, that is usually one static binary. The result is often a few megabytes plus the base image.",
    "Go is unusually good at this: a pure-Go binary built with `CGO_ENABLED=0` has no shared-library dependencies, and the Go compiler cross-compiles natively. So you can build every architecture on a fast amd64 builder instead of under slow QEMU emulation.",
  ),
  analogy: md(
    "A multi-stage build is a workshop and a shipping box. The workshop (build stage) is full of tools, offcuts and sawdust. You build the chair there, then put **only the chair** in the box (final stage). Nobody ships the workshop to the customer.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "This is what happens inside the build stage's `RUN go build`: packages are parsed, type-checked and compiled (each package result goes to the build cache), then linked into one binary. A BuildKit cache mount on `/root/.cache/go-build` keeps that cache between image builds, so only changed packages recompile. The final stage receives only the linked binary at the end of this pipeline.",
    ),
  },
  internals: md(
    "### How stages work",
    "Each `FROM` starts a new stage with a fresh filesystem. `AS build` names it. `COPY --from=build /out/api /api` copies a file out of that stage's filesystem. Only the **last** stage (or the one you pick with `--target`) becomes the image; earlier stages' layers are not part of it. BuildKit also skips stages the target doesn't depend on, and runs independent stages in parallel.",
    "### Cache mounts vs layer cache",
    "The layer cache is all-or-nothing: change `go.sum` and the whole `go mod download` layer reruns from scratch. A **cache mount** (`RUN --mount=type=cache,target=/go/pkg/mod`) is a persistent directory the builder keeps between builds and never puts in the image. Go's module cache and build cache are both safe to share this way (they're content-addressed and the go command locks them). So a dependency bump downloads only the new modules, and a code change recompiles only the changed packages.",
    "A **bind mount** (`--mount=type=bind,target=.`) exposes the build context to one `RUN` without creating a `COPY` layer. Combined with cache mounts, nothing but the final binary is written into the build stage's layers.",
    "### Cross-compiling instead of emulating",
    "For a multi-platform build (`--platform linux/amd64,linux/arm64`), BuildKit runs each stage once per target platform. If the build stage is `FROM golang:1.27`, the arm64 run executes the Go compiler under QEMU emulation, which is many times slower. `FROM --platform=$BUILDPLATFORM` pins the build stage to the builder's native platform, and the automatic `TARGETOS`/`TARGETARCH` arguments tell `go build` what to produce. This works because Go cross-compiles natively when cgo is off.",
    "### Version stamping",
    "`-ldflags \"-X main.version=1.4.2\"` makes the linker set a package-level **string variable** (not a constant) to that value. Since Go 1.18, `go build` also records module and build settings in the binary (`runtime/debug.ReadBuildInfo`, `go version -m`), including the VCS revision when the `.git` directory is available. The delivery lesson uses that.",
  ),
  deepDive: md(
    "### The Dockerfile",
    fence(`# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM golang:1.27 AS build
WORKDIR /src

# Download modules into a persistent cache mount, keyed by go.mod/go.sum.
RUN --mount=type=cache,target=/go/pkg/mod \\
    --mount=type=bind,source=go.mod,target=go.mod \\
    --mount=type=bind,source=go.sum,target=go.sum \\
    go mod download

ARG TARGETOS TARGETARCH
ARG VERSION=dev
RUN --mount=type=cache,target=/go/pkg/mod \\
    --mount=type=cache,target=/root/.cache/go-build \\
    --mount=type=bind,target=. \\
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \\
    go build -trimpath -ldflags="-X main.version=$VERSION" -o /out/api ./cmd/api

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/api /api
ENTRYPOINT ["/api"]`, 'dockerfile'),
    "Build and push for two architectures (requires a builder that supports multi-platform output, which `docker buildx` sets up):",
    fence(`docker buildx build \\
  --platform linux/amd64,linux/arm64 \\
  --build-arg VERSION=1.4.2 \\
  -t registry.example.com/orders-api:1.4.2 \\
  --push .`, 'sh'),
    "Notes:",
    "- `-trimpath` removes your machine's file-system paths from the binary, which helps reproducibility.\n- `-ldflags=\"-s -w\"` would strip the symbol table and DWARF debug info. On the lesson's sample program that took the binary from 2.4 MB to 1.6 MB (recorded locally with Go 1.27.5). It makes core-dump debugging harder, so treat it as a tradeoff rather than a default.\n- With `--mount=type=bind,target=.`, add `.dockerignore` entries anyway: the context is still sent to the builder.\n- The `distroless/static` base and the `nonroot` tag are covered in the next module.",
    "### Checking what got stamped",
    "Recorded locally with Go 1.27.5 after `CGO_ENABLED=0 go build -trimpath -ldflags \"-X main.version=1.4.2\" -o api .`:",
    fence(`$ ./api -version
api 1.4.2 (go1.27.5)
$ go version -m api
api: go1.27.5
	path	example.com/api
	mod	example.com/api	(devel)
	build	-buildmode=exe
	build	-compiler=gc
	build	-trimpath=true
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1`, 'text'),
    "There's no `vcs.revision` here because the sample wasn't built inside a Git checkout, and with `-trimpath` the `-ldflags` value isn't recorded in the build info. That's one reason teams stamp the version explicitly with `-X`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"runtime"
)

// Overridden at build time:
//
//	go build -ldflags "-X main.version=1.4.2" ./cmd/api
var version = "dev"

func run(args []string, out io.Writer) int {
	fs := flag.NewFlagSet("api", flag.ContinueOnError)
	fs.SetOutput(out)
	showVersion := fs.Bool("version", false, "print version and exit")
	addr := fs.String("addr", ":8080", "listen address")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *showVersion {
		fmt.Fprintf(out, "api %s (%s)\\n", version, runtime.Version())
		return 0
	}
	fmt.Fprintf(out, "listening on %s\\n", *addr)
	return 0
}

func main() {
	fmt.Println("exit", run([]string{"-version"}, os.Stdout))
	fmt.Println("exit", run([]string{"-addr", ":9090"}, os.Stdout))

	version = "1.4.2" // what -X main.version=1.4.2 does, before main runs
	fmt.Println("exit", run([]string{"-version"}, os.Stdout))
	fmt.Println("exit", run([]string{"-port", "80"}, os.Stdout))
}`,
    expectedOutput: `api dev (go1.27.5)
exit 0
listening on :9090
exit 0
api 1.4.2 (go1.27.5)
exit 0
flag provided but not defined: -port
Usage of api:
  -addr string
    	listen address (default ":8080")
  -version
    	print version and exit
exit 2`,
  },
  walkthrough: [
    { lines: [11, 14], text: "`version` must be a package-level `var` of type `string`. `-X` can't set constants, non-string types, or variables initialized by a function call. A typo in the `-X` path (`main.Version`) is silently ignored, so test the `-version` output in CI." },
    { lines: [16, 23], text: "`run` takes its arguments and output writer as parameters instead of reading `os.Args` and writing to `os.Stdout`, so it can be tested. `flag.ContinueOnError` makes `Parse` return an error instead of calling `os.Exit`." },
    { lines: [24, 27], text: "A `-version` flag lets you ask any running image what it is: `docker run --rm img -version`. `runtime.Version()` reports the toolchain that built the binary." },
    { lines: [33, 34], text: "Without `-X`, the default `dev` shows up. Seeing `dev` in production means the build pipeline forgot the flag." },
    { lines: [36, 38], text: "Assigning `version` here simulates what the linker does before the program starts. An unknown flag prints the usage text to `out` and returns exit code 2, the conventional code for usage errors." },
  ],
  mistakes: [
    {
      title: 'Shipping the build stage',
      wrong: `FROM golang:1.27
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /api ./cmd/api
ENTRYPOINT ["/api"]`,
      right: `FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /api ./cmd/api

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /api /api
ENTRYPOINT ["/api"]`,
      explanation: "The single-stage image contains a compiler, a shell, package managers, your source and the module cache. That makes it large, slow to pull and full of packages for vulnerability scanners to report. The final stage should contain the binary and the minimum the binary needs at run time.",
    },
    {
      title: 'Building under emulation for other architectures',
      wrong: `FROM golang:1.27 AS build
RUN go build -o /out/api ./cmd/api`,
      right: `FROM --platform=$BUILDPLATFORM golang:1.27 AS build
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /out/api ./cmd/api`,
      explanation: "With `--platform linux/arm64` on an amd64 builder, the first version runs the arm64 Go compiler under QEMU, which can turn a one-minute build into a much longer one. Pin the build stage to `$BUILDPLATFORM` and let Go cross-compile. The `ARG TARGETOS TARGETARCH` line is required: automatic platform args are only visible in a stage after you declare them.",
    },
    {
      title: 'Forgetting CGO_ENABLED=0 for a minimal base',
      wrong: `RUN go build -o /out/api ./cmd/api   # cgo on by default when a C compiler exists

FROM gcr.io/distroless/static-debian13:nonroot`,
      right: `RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api`,
      explanation: "The `golang` image has gcc, so cgo is enabled by default and packages such as `net` and `os/user` may link against glibc. The binary then fails to start on `static` or `scratch` with a confusing `no such file or directory` (it's the dynamic loader that's missing, not your binary). Build with `CGO_ENABLED=0`, or use a base with glibc such as `distroless/base` if you truly need cgo.",
    },
  ],
  bestPractices: [
    "Use a build stage based on a pinned `golang:1.27` image and a minimal final stage; copy only the binary (and what it needs).",
    "Use cache mounts for `/go/pkg/mod` and `/root/.cache/go-build` so CI rebuilds are incremental.",
    "Cross-compile from `--platform=$BUILDPLATFORM` with `TARGETOS`/`TARGETARCH` rather than emulating.",
    "Stamp a version with `-ldflags -X`, add a `-version` flag, and check its output in CI.",
    "Add `# syntax=docker/dockerfile:1` at the top so you get the current stable Dockerfile frontend features.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This multi-platform build produces arm64 images that crash with `exec format error` on arm64 nodes. Click the line that causes it.',
      code: `# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/api /api
ENTRYPOINT ["/api"]`,
      bugLines: [5],
      explanation: "The build stage runs natively on the builder (amd64), and `go build` without `GOOS`/`GOARCH` targets the builder's own platform. Every image, including the arm64 one, gets an amd64 binary. Declare `ARG TARGETOS TARGETARCH` and pass `GOOS=$TARGETOS GOARCH=$TARGETARCH`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `RUN --mount=type=cache,target=/root/.cache/go-build go build ...` give you?',
      options: [
        'The build cache is stored in the final image so containers start faster',
        'A directory that persists across builds but is never part of any image layer',
        'A cache that is shared with the Go toolchain on your laptop',
        'Automatic invalidation of the layer when any .go file changes',
      ],
      answer: 1,
      explanation: "Cache mounts live in the builder, outside the image. Go's build cache is content-addressed, so reusing it across builds is safe and makes rebuilds incremental.",
    },
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import "fmt"

var version = "dev"
var commit string

func main() {
	if commit == "" {
		commit = "unknown"
	}
	fmt.Printf("version=%s commit=%s\\n", version, commit)
}`,
      answer: `version=dev commit=unknown`,
      explanation: "Without `-ldflags -X`, `version` keeps its initializer and `commit` is the empty string, which the code replaces with `unknown`. Built with `-ldflags \"-X main.version=1.4.2 -X main.commit=abc123\"`, it would print `version=1.4.2 commit=abc123`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `FROM --platform=$BUILDPLATFORM` safe for the Go build stage, while it is often wrong for a stage that runs `apt-get install` of runtime libraries?',
      options: [
        'Go binaries are platform-independent bytecode',
        'With cgo off, the Go toolchain cross-compiles for any GOOS/GOARCH on any host, so building natively loses nothing',
        'BuildKit translates binaries between architectures automatically',
        'It is not safe; Go must always build under emulation',
      ],
      answer: 1,
      explanation: "Pure-Go cross-compilation is a toolchain feature. Packages installed by `apt-get` in a native-platform stage would be for the builder's architecture, which is why that pattern only suits stages whose output is architecture-neutral or explicitly cross-built.",
    },
  ],
  exercises: [
    {
      id: 'l7-docker-multistage-ex1',
      title: 'From TARGETPLATFORM to Go environment',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "BuildKit's `TARGETPLATFORM` is a string like `linux/arm/v7`: `os/arch` plus an optional variant. Write `goEnv(platform string) ([]string, error)` that returns the environment for a static cross-compile, in this order:",
        "1. `CGO_ENABLED=0`, `GOOS=<os>`, `GOARCH=<arch>`\n2. then, for a variant:\n   - `arm` with `v5`, `v6` or `v7` → `GOARM=5`/`6`/`7`\n   - `amd64` with `v1`…`v4` → `GOAMD64=v1`…`v4`\n   - `arm64` with `v8` → nothing extra (it's the baseline)\n   - any other variant → error",
        "Return an error for anything that isn't 2 or 3 non-empty, slash-separated parts.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// goEnv converts a BuildKit platform string (os/arch[/variant]), as found in
// TARGETPLATFORM, into the Go environment variables for cross-compiling.
func goEnv(platform string) ([]string, error) {
	parts := strings.Split(platform, "/")
	// TODO: validate parts, build the env slice, handle variants.
	_ = parts
	return nil, nil
}

func main() {
	for _, p := range []string{"linux/amd64", "linux/arm64/v8", "linux/arm/v7", "linux/amd64/v3", "linux", "linux/arm/v9"} {
		env, err := goEnv(p)
		fmt.Println(p, env, err)
	}
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// goEnv converts a BuildKit platform string (os/arch[/variant]), as found in
// TARGETPLATFORM, into the Go environment variables for cross-compiling.
func goEnv(platform string) ([]string, error) {
	parts := strings.Split(platform, "/")
	if len(parts) < 2 || len(parts) > 3 || parts[0] == "" || parts[1] == "" {
		return nil, fmt.Errorf("invalid platform %q", platform)
	}
	env := []string{"CGO_ENABLED=0", "GOOS=" + parts[0], "GOARCH=" + parts[1]}
	if len(parts) == 3 {
		switch arch, variant := parts[1], parts[2]; {
		case arch == "arm" && (variant == "v5" || variant == "v6" || variant == "v7"):
			env = append(env, "GOARM="+strings.TrimPrefix(variant, "v"))
		case arch == "amd64" && (variant == "v1" || variant == "v2" || variant == "v3" || variant == "v4"):
			env = append(env, "GOAMD64="+variant)
		case arch == "arm64" && variant == "v8":
			// v8 is the arm64 baseline; nothing to set.
		default:
			return nil, fmt.Errorf("unsupported variant %q for %s", variant, arch)
		}
	}
	return env, nil
}

func main() {
	for _, p := range []string{"linux/amd64", "linux/arm64/v8", "linux/arm/v7", "linux/amd64/v3", "linux", "linux/arm/v9"} {
		env, err := goEnv(p)
		fmt.Println(p, env, err)
	}
}`,
      hints: [
        "`strings.Split(\"linux/arm/v7\", \"/\")` gives `[linux arm v7]`. Check `len(parts)` and that the first two parts are non-empty.",
        "Start with `env := []string{\"CGO_ENABLED=0\", \"GOOS=\" + parts[0], \"GOARCH=\" + parts[1]}` and append to it.",
        "A tagless `switch { case arch == \"arm\" && ...: }` keeps the variant rules readable; the `default` case returns the error.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestGoEnv(t *testing.T) {
	tests := []struct {
		platform string
		want     []string
	}{
		{"linux/amd64", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=amd64"}},
		{"linux/arm64", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=arm64"}},
		{"linux/arm64/v8", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=arm64"}},
		{"linux/arm/v7", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=arm", "GOARM=7"}},
		{"linux/arm/v6", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=arm", "GOARM=6"}},
		{"linux/amd64/v3", []string{"CGO_ENABLED=0", "GOOS=linux", "GOARCH=amd64", "GOAMD64=v3"}},
		{"windows/amd64", []string{"CGO_ENABLED=0", "GOOS=windows", "GOARCH=amd64"}},
	}
	for _, tt := range tests {
		got, err := goEnv(tt.platform)
		if err != nil {
			t.Errorf("goEnv(%q) error: %v", tt.platform, err)
			continue
		}
		if !slices.Equal(got, tt.want) {
			t.Errorf("goEnv(%q) = %q, want %q", tt.platform, got, tt.want)
		}
	}
}

func TestGoEnvErrors(t *testing.T) {
	for _, p := range []string{"", "linux", "linux/", "/amd64", "linux/arm/v9", "linux/amd64/v7", "linux/arm64/v7", "linux/amd64/v3/x"} {
		if env, err := goEnv(p); err == nil {
			t.Errorf("goEnv(%q) = %q, want an error", p, env)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestGoEnv` and `TestGoEnvErrors` pass.',
    },
  ],
  summary: [
    'Multi-stage builds compile in a full golang stage and copy only the binary into a minimal final stage.',
    'Cache mounts keep Go\'s module and build caches between builds without putting them in the image.',
    'Pin the build stage to $BUILDPLATFORM and pass TARGETOS/TARGETARCH so Go cross-compiles instead of running under emulation.',
    'CGO_ENABLED=0 produces a static binary that runs on static/scratch bases.',
    '-ldflags "-X main.version=..." stamps a string variable; expose it with a -version flag and check it in CI.',
  ],
  furtherReading: [
    { title: 'Docker docs: Multi-stage builds', url: 'https://docs.docker.com/build/building/multi-stage/', kind: 'official' },
    { title: 'Docker docs: Optimize cache usage in builds (cache mounts)', url: 'https://docs.docker.com/build/cache/optimize/', kind: 'official' },
    { title: 'Docker docs: Multi-platform builds', url: 'https://docs.docker.com/build/building/multi-platform/', kind: 'official' },
    { title: 'cmd/go: Compile packages and dependencies (build flags)', url: 'https://pkg.go.dev/cmd/go#hdr-Compile_packages_and_dependencies', kind: 'official' },
    { title: 'cmd/link: -X flag', url: 'https://pkg.go.dev/cmd/link', kind: 'official' },
  ],
  glossary: ['cross-compilation', 'cgo', 'build-cache', 'go-build', 'sd-multi-stage-build', 'sd-distroless'],
  thinking: {
    model:
      'A multi-stage Dockerfile is a workshop and a shipping box. The workshop (the golang stage) has every tool and the caches; the box (the final stage) gets only the finished binary. Anything you do not explicitly carry across with `COPY --from` stays behind in the workshop.',
    questions: [
      'What does the running service actually need: one static binary, plus which data files?',
      'Is the build stage pinned to the build machine\'s platform, so Go cross-compiles instead of running under emulation?',
      'Is cgo off, so the binary runs on a base image with no libc?',
      'Are the module and build caches kept between builds without ending up in the image?',
      'Can I ask the built binary which version and commit it is?',
    ],
    approach: [
      'Start the build stage `FROM --platform=$BUILDPLATFORM` a pinned golang image.',
      'Download modules and build with cache mounts, setting `GOOS` and `GOARCH` from `TARGETOS` and `TARGETARCH`.',
      'Build with `CGO_ENABLED=0` and stamp the version with `-ldflags -X`.',
      'Start the final stage from a minimal base and `COPY --from` only the binary and the files it reads.',
      'Run the image with `-version` in CI to prove the stamp and the platform are right.',
    ],
    rulesOfThumb: [
      'If the final stage starts `FROM golang`, you are shipping the workshop.',
      'Cross-compile with Go, not QEMU; native cross-builds are usually many times faster.',
      'Cache mounts for Go\'s caches; layers only for things the final image needs.',
      '`-X` sets only string variables; a typo in the symbol path is silently ignored, so check the output.',
    ],
    misconceptions: [
      {
        myth: 'Building for arm64 needs an arm64 machine or emulation.',
        reality: 'Pure Go code cross-compiles by setting `GOOS` and `GOARCH`. Emulation is needed only to run foreign binaries, such as a cgo C toolchain.',
      },
      {
        myth: 'A smaller image is only about download speed.',
        reality: 'The bigger win is fewer packages for scanners to flag and fewer tools for an attacker to use after a compromise.',
      },
    ],
    models: ['short-feedback-loops', 'think-like-an-attacker'],
  },
}
