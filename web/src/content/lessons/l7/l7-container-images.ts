import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-container-images',
  moduleId: 'l7-m17-containerized-go',
  title: 'Minimal, secure Go images',
  minutes: 14,
  objectives: [
    'Build static Go binaries and explain why CGO_ENABLED=0 matters for minimal bases',
    'Choose between distroless/static and scratch, and know what scratch is missing',
    'Supply CA certificates and time-zone data, or embed tzdata with time/tzdata',
    'Run as a non-root numeric user with a read-only root filesystem',
    'Replace curl-based health checks with a -healthcheck mode in the binary itself',
  ],
  skills: ['production', 'security', 'cloud'],
  intro: md(
    "A Go binary built with `CGO_ENABLED=0` needs almost nothing from the operating system: no libc, no shell, no package manager. So the best final image for a Go service contains the binary and only the handful of **data files** it reads at run time.",
    "Smaller images pull faster and start faster on new nodes, but the bigger win is security. Every extra package is something a vulnerability scanner reports, and every shell or tool is something an attacker can use after a compromise. An image with no shell makes many post-exploitation tricks impossible.",
    "The two common choices are **distroless static** (`gcr.io/distroless/static-debian13`, about 2 MiB: CA certificates, tzdata, `/etc/passwd` with `root` and `nonroot` users, `/tmp`) and **scratch** (completely empty). This lesson shows what each needs and how to run them safely.",
  ),
  analogy: md(
    "Moving into a furnished apartment versus an empty one. Distroless static is a studio with the essentials already in: a phone book (CA certs), a clock set to local time (tzdata) and a name on the door (`/etc/passwd`). Scratch is bare walls. You can live there, but you must bring the phone book and clock yourself, or you'll find out they're missing the first time you need them, in production.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'containers' } },
    caption: md(
      "Containers share the host kernel; the image only supplies the filesystem. For a static Go binary, that filesystem can be almost empty. Look at what a container sees at `/`: in a distroless static image that is your binary plus a few data files, with no shell or package manager.",
    ),
  },
  internals: md(
    "### What makes a Go binary static",
    "With `CGO_ENABLED=0`, the Go toolchain links everything itself, including its own DNS resolver (`net`) and user lookup (`os/user` reads `/etc/passwd` directly). The result has no dynamic loader dependency. With cgo enabled (the default when a C compiler is present, as in the `golang` image), some standard packages link against glibc, and the binary can't start on `static` or `scratch`.",
    "### What a Go service still reads from disk",
    "- **CA certificates.** `crypto/x509` loads system roots from well-known paths; on Linux the first is `/etc/ssl/certs/ca-certificates.crt`. Without it, every outbound HTTPS call fails with `x509: certificate signed by unknown authority`. (The `SSL_CERT_FILE` and `SSL_CERT_DIR` environment variables override the paths.)\n- **Time-zone data.** `time.LoadLocation(\"Europe/Berlin\")` reads `/usr/share/zoneinfo` (or `$ZONEINFO`). Importing `time/tzdata` (or building with `-tags timetzdata`) embeds the database, adding about 450 KB, and is used only when the system files are missing.\n- **`/etc/passwd`**, only if code looks users up by name. Kubernetes' `runAsNonRoot` check needs a **numeric** UID in the image config, which is why `USER 65532:65532` is preferable to `USER nonroot` on scratch.\n- **`/tmp`**, if anything calls `os.CreateTemp` or `os.TempDir`.",
    "### Users and privileges",
    "Containers run as root (UID 0) unless told otherwise. Root in a container isn't root on the host, but it's still the wrong default: a kernel or runtime escape starts with more privilege, and the process can rewrite its own binary. Distroless `:nonroot` tags set the user to UID 65532. Combine that with a read-only root filesystem and dropped Linux capabilities in the orchestrator (next module).",
  ),
  deepDive: md(
    "### distroless static (recommended default)",
    fence(`FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/api /api
ENTRYPOINT ["/api"]`, 'dockerfile fragment'),
    "### scratch, with the files copied in",
    fence(`FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -tags timetzdata -o /out/api ./cmd/api

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /out/api /api
USER 65532:65532
ENTRYPOINT ["/api"]`, 'dockerfile'),
    "This works because the Debian-based `golang` image ships `ca-certificates`. You're now responsible for keeping that bundle current: rebuild regularly.",
    "### Debugging an image with no shell",
    "You can't `docker exec -it api sh` into distroless. Options: distroless `:debug` / `:debug-nonroot` tags add a BusyBox shell (use them temporarily, not in production); `kubectl debug -it <pod> --image=busybox --target=api` attaches an ephemeral debug container that shares the target's process namespace; or build observability into the binary (logs, `/debug/pprof` on an internal port).",
    "### Health checks without curl",
    "Docker's `HEALTHCHECK CMD curl ...` doesn't work without curl. Instead the binary checks itself: `HEALTHCHECK CMD [\"/api\", \"-healthcheck\"]`. Kubernetes ignores `HEALTHCHECK` and uses its own HTTP probes, so this mainly matters for plain Docker and compose. You'll build `probe` in the exercise.",
    "### Pinning by digest",
    "`gcr.io/distroless/static-debian13:nonroot` is a moving tag. For reproducible builds, pin `@sha256:<digest>` and let a bot such as Dependabot or Renovate open PRs when the digest changes.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io/fs"
	"testing/fstest"
	"time"
	_ "time/tzdata" // embed the zone database (~450 KB) in the binary
)

// What a Go service may need from the image at run time.
var needs = []struct{ path, why string }{
	{"etc/ssl/certs/ca-certificates.crt", "verify TLS certificates of outbound HTTPS calls"},
	{"usr/share/zoneinfo", "time.LoadLocation (unless tzdata is embedded)"},
	{"etc/passwd", "user name lookups (numeric UIDs work without it)"},
	{"tmp", "os.TempDir / os.CreateTemp"},
}

func audit(name string, image fs.FS) {
	fmt.Println(name + ":")
	for _, n := range needs {
		if _, err := fs.Stat(image, n.path); err != nil {
			fmt.Printf("  missing /%s -> %s\\n", n.path, n.why)
		}
	}
}

func main() {
	scratch := fstest.MapFS{"api": {Data: []byte("ELF")}}
	distroless := fstest.MapFS{
		"api":                               {Data: []byte("ELF")},
		"etc/ssl/certs/ca-certificates.crt": {Data: []byte("certs")},
		"usr/share/zoneinfo/UTC":            {Data: []byte("TZif")},
		"etc/passwd":                        {Data: []byte("nonroot:x:65532:65532::/home/nonroot:/sbin/nologin\\n")},
		"tmp":                               {Mode: fs.ModeDir | 0o1777},
	}
	audit("scratch", scratch)
	audit("distroless/static", distroless)

	// Works even on scratch, because of the time/tzdata import.
	loc, err := time.LoadLocation("Asia/Kolkata")
	if err != nil {
		fmt.Println(err)
		return
	}
	t := time.Date(2026, 12, 23, 9, 30, 0, 0, time.UTC)
	fmt.Println(t.In(loc).Format(time.RFC3339))
}`,
    expectedOutput: `scratch:
  missing /etc/ssl/certs/ca-certificates.crt -> verify TLS certificates of outbound HTTPS calls
  missing /usr/share/zoneinfo -> time.LoadLocation (unless tzdata is embedded)
  missing /etc/passwd -> user name lookups (numeric UIDs work without it)
  missing /tmp -> os.TempDir / os.CreateTemp
distroless/static:
2026-12-23T15:00:00+05:30`,
  },
  walkthrough: [
    { lines: [3, 9], text: "The blank import `_ \"time/tzdata\"` registers an embedded copy of the zone database. It's only consulted if the system files are missing, so it is harmless on distroless and essential on scratch. Import it in `main`, not in libraries." },
    { lines: [11, 17], text: "The four things a typical Go service reads from the image at run time. Your service may need fewer (no outbound TLS, UTC only) or more (a config file, templates; prefer `embed` for those)." },
    { lines: [19, 26], text: "`audit` works on any `fs.FS`. Here the images are modeled with `fstest.MapFS`, a simulation; in a real pipeline you could run a similar check against an exported image filesystem." },
    { lines: [28, 38], text: "Scratch is empty apart from the binary, so all four checks fail. The distroless static model has every file, so nothing is reported. Note the distroless `/etc/passwd` entry for `nonroot` with UID 65532." },
    { lines: [40, 47], text: "`LoadLocation` succeeds even though there's no `/usr/share/zoneinfo` in a scratch image, because the database is embedded. 09:30 UTC is 15:00 in India (UTC+05:30)." },
  ],
  mistakes: [
    {
      title: 'scratch without CA certificates',
      wrong: `FROM scratch
COPY --from=build /out/api /api
ENTRYPOINT ["/api"]`,
      right: `FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /out/api /api
USER 65532:65532
ENTRYPOINT ["/api"]`,
      explanation: md(
        "The service starts fine and every outbound HTTPS call fails:",
        fence(`tls: failed to verify certificate: x509: certificate signed by unknown authority`, 'text'),
        "This often isn't noticed until the first call to a payment provider or OAuth server. Copy the bundle in, or use `distroless/static`, which includes it.",
      ),
    },
    {
      title: 'Using a user name on scratch, or no user at all',
      wrong: `FROM scratch
COPY --from=build /out/api /api
USER nonroot
ENTRYPOINT ["/api"]`,
      right: `USER 65532:65532`,
      explanation: "Scratch has no `/etc/passwd`, so the runtime can't resolve `nonroot` and the container fails to start (`unable to find user nonroot`). Leaving `USER` out runs as root. Use a numeric UID:GID; Kubernetes `runAsNonRoot` can verify a numeric user but not a name.",
    },
    {
      title: 'Loading time zones on a bare image',
      wrong: `loc, err := time.LoadLocation("America/New_York")
// err: unknown time zone America/New_York`,
      right: `import _ "time/tzdata" // in package main

loc, err := time.LoadLocation("America/New_York")`,
      explanation: "On scratch (or Alpine without the `tzdata` package) there's no zone database, so `LoadLocation` returns an error. If your code ignores it, `loc` is nil and later conversions panic or silently fall back to UTC. Embed `time/tzdata` or ship the files.",
    },
    {
      title: 'Building a dynamically linked binary for a static base',
      wrong: `RUN go build -o /out/api ./cmd/api`,
      right: `RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api`,
      explanation: "With cgo on, a binary that uses `net` or `os/user` (almost every service) links against glibc and depends on its dynamic loader. On `static` or `scratch` the container fails immediately with `exec /api: no such file or directory`, which is confusing because `/api` is right there; it's the loader that's missing.",
    },
  ],
  bestPractices: [
    "Default to `gcr.io/distroless/static-debian13:nonroot` for pure-Go services; use scratch only if you deliberately manage certs and tzdata.",
    "Build with `CGO_ENABLED=0`, and import `time/tzdata` in `main` if you use named time zones.",
    "Run as a numeric non-root user and plan for a read-only root filesystem (write only to mounted volumes or `/tmp`).",
    "Pin base images by digest and rebuild regularly so CA bundles and base packages stay current.",
    "Debug with ephemeral containers or `:debug` tags rather than adding a shell to production images.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Your Go service on a `scratch` image starts, serves requests, and logs `x509: certificate signed by unknown authority` when calling an external API. What is the fix?',
      options: [
        'Set `InsecureSkipVerify: true` in the TLS config',
        'Copy `/etc/ssl/certs/ca-certificates.crt` into the image (or switch to distroless/static)',
        'Rebuild with CGO_ENABLED=1',
        'Import `time/tzdata`',
      ],
      answer: 1,
      explanation: "There are no root certificates in scratch. Skipping verification would make the connection trivially interceptable. Ship the CA bundle.",
    },
    {
      kind: 'predict',
      prompt: 'This program embeds tzdata. What does it print?',
      code: `package main

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

func main() {
	loc, err := time.LoadLocation("Asia/Tokyo")
	if err != nil {
		fmt.Println("error:", err)
		return
	}
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fmt.Println(t.In(loc).Format("2006-01-02 15:04 MST"))
}`,
      answer: `2026-01-01 09:00 JST`,
      explanation: "Tokyo is UTC+9 with no daylight saving time, so midnight UTC is 09:00 JST. The embedded database makes this work even on a bare image.",
    },
    {
      kind: 'findbug',
      prompt: 'This image is meant to run as non-root on Kubernetes with `runAsNonRoot: true`, but the pod is rejected. Click the line responsible.',
      code: `FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/api /api
USER app
ENTRYPOINT ["/api"]`,
      bugLines: [9],
      explanation: "`app` is a name, and scratch has no `/etc/passwd` to resolve it. The kubelet can't verify a non-numeric user is non-root, so it refuses to start the container. Use `USER 65532:65532`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is the strongest security reason to prefer distroless/static over a full Debian image for a Go service?',
      options: [
        'It makes the Go code run faster',
        'It has no shell or package manager, so there is far less for scanners to flag and for an attacker to use',
        'It enables the race detector',
        'It encrypts the binary',
      ],
      answer: 1,
      explanation: "Runtime speed is the same; the binary is identical. The win is attack surface: fewer packages to patch and no tooling for an attacker who gets code execution.",
    },
  ],
  exercises: [
    {
      id: 'l7-container-images-ex1',
      title: 'A self-contained health check',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Distroless images have no curl, so the binary checks itself with `HEALTHCHECK CMD [\"/api\", \"-healthcheck\"]`. Implement `probe`:",
        "- Build a `GET` request for `url` bound to `ctx` (`http.NewRequestWithContext`), so a timeout or cancellation stops it.\n- Send it with `client`, and always close the response body.\n- Return `nil` for any 2xx status, and an error that includes the status code otherwise.\n- Return transport errors as they are (they wrap `context.Canceled` when the context was cancelled).",
        "The tests use an in-process `http.RoundTripper`, so no network is needed.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"time"
)

// probe performs GET url and returns nil only for a 2xx response.
// Distroless images have no curl, so the binary checks itself:
//
//	HEALTHCHECK CMD ["/api", "-healthcheck"]
func probe(ctx context.Context, client *http.Client, url string) error {
	// TODO: build a GET request bound to ctx, send it with client,
	// close the body, and return an error for any non-2xx status.
	return nil
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "-healthcheck" {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if err := probe(ctx, http.DefaultClient, "http://127.0.0.1:8080/healthz"); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	fmt.Println("server mode (not started in this exercise)")
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"
)

// probe performs GET url and returns nil only for a 2xx response.
// Distroless images have no curl, so the binary checks itself:
//
//	HEALTHCHECK CMD ["/api", "-healthcheck"]
func probe(ctx context.Context, client *http.Client, url string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("unhealthy: status %d", resp.StatusCode)
	}
	return nil
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "-healthcheck" {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if err := probe(ctx, http.DefaultClient, "http://127.0.0.1:8080/healthz"); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	fmt.Println("server mode (not started in this exercise)")
}`,
      hints: [
        "`req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)`, then `resp, err := client.Do(req)`.",
        "`defer resp.Body.Close()` right after checking the error from `Do`. Draining the body with `io.Copy(io.Discard, resp.Body)` lets the connection be reused.",
        "Check `resp.StatusCode < 200 || resp.StatusCode > 299` and return `fmt.Errorf(\"unhealthy: status %d\", resp.StatusCode)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

// handlerTransport serves requests in-process, without a network.
type handlerTransport struct{ h http.Handler }

func (t handlerTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if err := r.Context().Err(); err != nil {
		return nil, err
	}
	rec := httptest.NewRecorder()
	t.h.ServeHTTP(rec, r)
	return rec.Result(), nil
}

func clientFor(status int) *http.Client {
	return &http.Client{Transport: handlerTransport{http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/healthz" {
			http.Error(w, "unexpected request", http.StatusTeapot)
			return
		}
		w.WriteHeader(status)
	})}}
}

func TestHealthy(t *testing.T) {
	for _, code := range []int{200, 204} {
		if err := probe(context.Background(), clientFor(code), "http://app.example.com/healthz"); err != nil {
			t.Errorf("status %d: got %v, want nil", code, err)
		}
	}
}

func TestUnhealthy(t *testing.T) {
	for _, code := range []int{301, 404, 500, 503} {
		err := probe(context.Background(), clientFor(code), "http://app.example.com/healthz")
		if err == nil {
			t.Errorf("status %d: got nil error, want unhealthy", code)
			continue
		}
		if !strings.Contains(err.Error(), strconv.Itoa(code)) {
			t.Errorf("status %d: error %q should mention the status code", code, err)
		}
	}
}

func TestUsesContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := probe(ctx, clientFor(200), "http://app.example.com/healthz")
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v, want an error wrapping context.Canceled (use http.NewRequestWithContext)", err)
	}
}` },
      expectedOutputDescription: '`TestHealthy`, `TestUnhealthy` and `TestUsesContext` pass.',
    },
  ],
  summary: [
    'A CGO_ENABLED=0 Go binary needs only a few data files from its image, not an operating system.',
    'distroless/static provides CA certs, tzdata, /etc/passwd and /tmp in about 2 MiB; scratch provides nothing.',
    'Without CA certs, outbound TLS fails; without tzdata, LoadLocation fails unless you import time/tzdata.',
    'Run as a numeric non-root UID (65532 in distroless :nonroot) so orchestrators can verify it.',
    'With no shell in the image, build health checks and diagnostics into the binary and debug with ephemeral containers.',
  ],
  furtherReading: [
    { title: 'GoogleContainerTools/distroless', url: 'https://github.com/GoogleContainerTools/distroless', kind: 'repo' },
    { title: 'Package time/tzdata', url: 'https://pkg.go.dev/time/tzdata', kind: 'package' },
    { title: 'Package crypto/x509 (SystemCertPool)', url: 'https://pkg.go.dev/crypto/x509#SystemCertPool', kind: 'package' },
    { title: 'Kubernetes: Debug running pods (ephemeral containers)', url: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/', kind: 'official' },
    { title: 'Dockerfile reference: HEALTHCHECK', url: 'https://docs.docker.com/reference/dockerfile/#healthcheck', kind: 'official' },
  ],
  glossary: ['cgo', 'cross-compilation', 'sd-distroless', 'sd-multi-stage-build', 'sd-container-image', 'sd-image-digest'],
  thinking: {
    model:
      'Treat the final image as a list of files you could name one by one: the binary, CA certificates, time-zone data, a passwd entry. Everything else is attack surface and scanner noise. With no shell inside, any tool you will want at 3 a.m. must be built into the binary or brought in from outside.',
    questions: [
      'Is the binary statically linked, so it runs without libc?',
      'Does it make outbound TLS calls (needs CA certificates) or load time zones (needs tzdata)?',
      'Which numeric UID does it run as, and is the root filesystem read-only?',
      'How will health checks and debugging work without a shell or curl?',
      'Is the base image pinned by digest, and who keeps it updated?',
    ],
    approach: [
      'Build with `CGO_ENABLED=0` and confirm the binary is static.',
      'Start from distroless static `:nonroot`; drop to scratch only if you can name every file you add.',
      'Get certificates and tzdata from the base, or embed tzdata with `import _ "time/tzdata"`.',
      'Set a numeric `USER` and run with a read-only root filesystem, plus a writable volume only where needed.',
      'Add a `-healthcheck` mode to the binary and debug with ephemeral containers.',
    ],
    rulesOfThumb: [
      'distroless static is the default; scratch is for when every file is accounted for.',
      'Use a numeric UID (65532 on distroless `:nonroot`) so the orchestrator can verify non-root without reading `/etc/passwd`.',
      'If HTTPS calls fail with "certificate signed by unknown authority" only inside the container, check the CA bundle first.',
    ],
    misconceptions: [
      {
        myth: 'scratch is always the most secure choice.',
        reality: 'It is the smallest, but it is easy to forget CA certificates, tzdata or a user, and fixing that adds back what distroless already provides, already reviewed.',
      },
      {
        myth: 'No shell in the image means you cannot debug it.',
        reality: 'Ephemeral debug containers can share the pod\'s process namespace, and health and diagnostic modes can live in the Go binary itself.',
      },
    ],
    models: ['think-like-an-attacker', 'blast-radius'],
  },
}
