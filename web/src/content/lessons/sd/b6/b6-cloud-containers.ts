import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"syscall"
	"time"
)

func main() {
	started := make(chan struct{})
	release := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /work", func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release // simulated slow work (e.g. a DB call)
		fmt.Fprint(w, "done")
	})

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	listenerClosed := make(chan struct{})
	srv.RegisterOnShutdown(func() { close(listenerClosed) })

	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()
	url := "http://" + ln.Addr().String() + "/work"

	// In production: signal.Notify(sigCh, syscall.SIGTERM, os.Interrupt).
	sigCh := make(chan os.Signal, 1)

	inflight := make(chan string, 1)
	go func() {
		resp, err := http.Get(url)
		if err != nil {
			inflight <- "error: " + err.Error()
			return
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		inflight <- fmt.Sprintf("%d %s", resp.StatusCode, body)
	}()
	<-started
	fmt.Println("in-flight request started")

	sigCh <- syscall.SIGTERM // what the container runtime sends on stop
	sig := <-sigCh
	fmt.Println("received", sig)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	shutdownErr := make(chan error, 1)
	go func() { shutdownErr <- srv.Shutdown(ctx) }()

	<-listenerClosed
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	_, err = client.Get(url)
	fmt.Println("new request refused:", errors.Is(err, syscall.ECONNREFUSED))

	close(release) // the slow work finishes
	fmt.Println("in-flight response:", <-inflight)
	fmt.Println("Shutdown returned:", <-shutdownErr)
	fmt.Println("Serve returned:", <-serveErr)
}`

const runStarter = `package main

import (
	"context"
	"net"
	"net/http"
	"os"
	"time"
)

// Run serves on ln until a signal arrives on sig, then shuts srv down
// gracefully, giving in-flight requests up to grace to finish.
// It returns nil after a clean shutdown, the context error if the grace
// period ran out, or any real error from Serve.
func Run(srv *http.Server, ln net.Listener, sig <-chan os.Signal, grace time.Duration) error {
	// TODO: start srv.Serve(ln) in a goroutine, wait for either a Serve
	// error or a signal, then call srv.Shutdown with a grace-period context.
	_ = context.Background
	return nil
}

func main() {}
`

const runSolution = `package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"time"
)

// Run serves on ln until a signal arrives on sig, then shuts srv down
// gracefully, giving in-flight requests up to grace to finish.
// It returns nil after a clean shutdown, the context error if the grace
// period ran out, or any real error from Serve.
func Run(srv *http.Server, ln net.Listener, sig <-chan os.Signal, grace time.Duration) error {
	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()

	select {
	case err := <-serveErr:
		// Serve stopped on its own: that is a real failure.
		return err
	case <-sig:
	}

	ctx, cancel := context.WithTimeout(context.Background(), grace)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		return err
	}
	// Serve has returned http.ErrServerClosed: expected, not a failure.
	if err := <-serveErr; err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() {}
`

const runTest = `package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"syscall"
	"testing"
	"time"
)

func start(t *testing.T, h http.Handler, grace time.Duration) (string, chan os.Signal, chan error) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	sig := make(chan os.Signal, 1)
	done := make(chan error, 1)
	go func() { done <- Run(&http.Server{Handler: h}, ln, sig, grace) }()
	return "http://" + ln.Addr().String(), sig, done
}

func TestInFlightRequestCompletes(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		io.WriteString(w, "done")
	})
	url, sig, done := start(t, h, 5*time.Second)

	got := make(chan string, 1)
	go func() {
		resp, err := http.Get(url)
		if err != nil {
			got <- "error: " + err.Error()
			return
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		got <- string(b)
	}()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("request never reached the handler: is Run serving on ln?")
	}
	sig <- syscall.SIGTERM

	select {
	case err := <-done:
		t.Fatalf("Run returned (%v) while a request was still in flight", err)
	case <-time.After(100 * time.Millisecond):
	}
	close(release)
	if body := <-got; body != "done" {
		t.Fatalf("in-flight response = %q, want %q", body, "done")
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Run returned %v after a clean shutdown, want nil", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Run did not return after the in-flight request finished")
	}
}

func TestGracePeriodExpires(t *testing.T) {
	started := make(chan struct{})
	block := make(chan struct{})
	defer close(block)
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-block // never finishes within the grace period
	})
	url, sig, done := start(t, h, 50*time.Millisecond)
	go http.Get(url)
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("request never reached the handler: is Run serving on ln?")
	}
	sig <- syscall.SIGTERM
	select {
	case err := <-done:
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Run returned %v, want context.DeadlineExceeded", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Run ignored the grace period")
	}
}
`

const cpuStarter = `package main

import (
	"errors"
	"fmt"
)

var ErrFormat = errors.New("bad cpu.max format")

// ParseCPUMax parses the contents of a cgroup v2 cpu.max file, "$MAX $PERIOD"
// (both in microseconds), e.g. "150000 100000" = 1.5 CPUs. "max" for $MAX
// means no limit. It returns the CPU limit and whether a limit is set.
func ParseCPUMax(s string) (cpus float64, limited bool, err error) {
	// TODO
	return 0, false, nil
}

func main() {
	fmt.Println(ParseCPUMax("150000 100000\\n"))
}
`

const cpuSolution = `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var ErrFormat = errors.New("bad cpu.max format")

// ParseCPUMax parses the contents of a cgroup v2 cpu.max file, "$MAX $PERIOD"
// (both in microseconds), e.g. "150000 100000" = 1.5 CPUs. "max" for $MAX
// means no limit. It returns the CPU limit and whether a limit is set.
func ParseCPUMax(s string) (cpus float64, limited bool, err error) {
	f := strings.Fields(s)
	if len(f) != 2 {
		return 0, false, fmt.Errorf("%w: %q", ErrFormat, s)
	}
	period, err := strconv.ParseUint(f[1], 10, 64)
	if err != nil || period == 0 {
		return 0, false, fmt.Errorf("%w: period %q", ErrFormat, f[1])
	}
	if f[0] == "max" {
		return 0, false, nil
	}
	quota, err := strconv.ParseUint(f[0], 10, 64)
	if err != nil {
		return 0, false, fmt.Errorf("%w: quota %q", ErrFormat, f[0])
	}
	return float64(quota) / float64(period), true, nil
}

func main() {
	fmt.Println(ParseCPUMax("150000 100000\\n"))
}
`

const cpuTest = `package main

import (
	"errors"
	"testing"
)

func TestParseCPUMax(t *testing.T) {
	tests := []struct {
		in      string
		cpus    float64
		limited bool
	}{
		{"150000 100000\\n", 1.5, true},
		{"200000 100000", 2, true},
		{"50000 100000", 0.5, true},
		{"max 100000\\n", 0, false},
	}
	for _, tt := range tests {
		cpus, limited, err := ParseCPUMax(tt.in)
		if err != nil || cpus != tt.cpus || limited != tt.limited {
			t.Errorf("ParseCPUMax(%q) = %v, %v, %v; want %v, %v, nil", tt.in, cpus, limited, err, tt.cpus, tt.limited)
		}
	}
}

func TestParseCPUMaxErrors(t *testing.T) {
	for _, in := range []string{"", "100000", "abc 100000", "100000 0", "1 2 3"} {
		if _, _, err := ParseCPUMax(in); !errors.Is(err, ErrFormat) {
			t.Errorf("ParseCPUMax(%q) error = %v, want one wrapping ErrFormat", in, err)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-containers',
  moduleId: 'b6-m2-containers',
  title: 'Containers from first principles',
  minutes: 45,
  glossary: ['sd-container', 'sd-namespace', 'sd-cgroup', 'sd-container-image', 'sd-pid-1'],
  objectives: [
    'Explain a container as an ordinary Linux process isolated by namespaces and limited by cgroups',
    'Describe how layered, content-addressed images work and why layer order matters for build caching',
    'Write a multi-stage Dockerfile that produces a small static Go image on distroless',
    'Handle SIGTERM in Go with http.Server.Shutdown so in-flight requests finish',
    'Choose between VMs, containers and serverless for a given workload',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "A container is not a small virtual machine. It is a **normal Linux process** that the kernel shows a restricted view of the system (its own process tree, network stack, hostname and filesystem) and whose CPU and memory use is capped. There is no second kernel and no hardware emulation, which is why a container starts in milliseconds and costs almost nothing beyond the process itself.",
    "Containers solved a packaging problem as much as an isolation problem. \"Works on my machine\" usually means a different libc, a missing config file or a different runtime version. An **image** bundles the program with exactly the filesystem it expects, and the same image runs on a laptop, in CI and in production.",
    "For Go this fits unusually well: `CGO_ENABLED=0 go build` produces a single static binary, so the image can contain almost nothing else. This lesson builds the model from the kernel up, then shows what a containerized Go service must do itself, above all shutting down cleanly when the platform sends `SIGTERM`.",
  ),
  analogy: md(
    "Think of an apartment building. Every tenant shares the same foundation, plumbing and electrical supply (the **kernel**). Each apartment has its own front door number, mailbox and view out of the window (the **namespaces**: tenants cannot see each other's rooms). Each apartment also has its own fuse box and water meter (the **cgroups**): if one tenant runs every appliance at once, their fuse trips; the neighbours' power stays on.",
    "The **image** is the architect's plan: a stack of transparent sheets (the base floor plan, then plumbing, then furniture) laid on top of each other. Many apartments are built from the same sheets, and only each tenant's own scribbles (the writable layer) differ. A **VM**, by contrast, is a separate house with its own foundation.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'containers' } },
    caption: md(
      "Simulation (model). Start a container and watch the runtime create namespaces and a cgroup, then stack the image's read-only layers under a writable layer. Change a source file and rebuild to see which build steps hit the cache: everything above the first changed layer is reused, everything after it is rebuilt.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'linux-processes' } },
      caption: md(
        "Simulation (model). A container's main process is still a process: it has a PID (PID 1 inside its namespace), open file descriptors and a listening port. Compare `SIGTERM` (a request to stop that the program can handle) with `SIGKILL` (cannot be caught). Container runtimes send `SIGTERM` first and `SIGKILL` after a grace period.",
      ),
    },
    {
      spec: { kind: 'cloud', props: { scenario: 'container-networking' } },
      caption: md(
        "Simulation (model). Each container gets its own network namespace with a virtual ethernet (veth) pair plugged into a bridge on the host. Publishing a port (`-p 8080:8080`) adds a NAT rule on the host; containers on the same user-defined network reach each other by name through the runtime's DNS.",
      ),
    },
  ],
  internals: md(
    "### Namespaces: what a process can see",
    "A namespace wraps a global resource so processes inside it see their own isolated instance. Linux provides (see `namespaces(7)`): **PID** (own process tree; the first process is PID 1), **network** (own interfaces, routes, ports, firewall rules), **mount** (own filesystem tree), **UTS** (own hostname), **IPC**, **user** (UID 0 inside can map to an unprivileged UID outside), **cgroup** and **time**. A runtime creates them with `clone(2)`/`unshare(2)` flags, then starts your program inside.",
    "### cgroups: how much a process can use",
    "Control groups (cgroup v2 on current distributions) account for and limit resources for a group of processes through files under `/sys/fs/cgroup`:",
    "- `cpu.max` contains `$MAX $PERIOD` in microseconds. `100000 100000` means one CPU's worth of time per 100 ms period; exceed it and the group is **throttled** until the next period. `max` means no limit.\n- `memory.max` is a hard limit. If usage reaches it and cannot be reclaimed, the kernel's **OOM killer** runs inside the cgroup. The container exits with status 137 (128 + 9, `SIGKILL`); Kubernetes reports `OOMKilled`.\n- `pids.max` caps the number of tasks (a fork-bomb guard).",
    "### Images: layered, content-addressed filesystems",
    "An OCI image is a **manifest** listing a **config** (entrypoint, env, user, working dir) and an ordered list of **layers**. Each layer is a tar archive of filesystem changes, identified by the SHA-256 digest of its content. At run time a union filesystem (typically overlayfs) stacks the read-only layers and adds one writable layer per container; deleting a file in a higher layer only hides it.",
    "Consequences: identical layers are stored and pulled once and shared by every image that uses them; a build step is cached when its inputs are unchanged, so put rarely changing steps (`go mod download`) before frequently changing ones (`COPY . .`); and anything written to the container's writable layer disappears with the container, so state belongs in volumes or external stores.",
    "### The runtime stack",
    "`docker run` → dockerd → **containerd** (pulls images, manages lifecycle) → **runc** (an implementation of the OCI runtime spec that sets up namespaces and cgroups, then `exec`s your binary). Kubernetes talks to containerd (or CRI-O) through the Container Runtime Interface. All of them end at the same kernel features.",
    "### What this means for a Go binary",
    "- **Spec/OS guarantee:** your process is PID 1 in its namespace. The kernel does not apply default signal actions to PID 1 for signals it has no handler for. Go installs its own handlers, and by default **`SIGTERM` makes a Go program exit immediately** (documented in `os/signal`). It does not drain requests unless you call `signal.Notify` and shut down yourself.\n- **Static binary:** with `CGO_ENABLED=0` the binary needs no libc, so a `scratch` or `distroless/static` final image works. You still need CA certificates for outbound TLS and time zone data if you use `time.LoadLocation` (distroless/static includes both; for `scratch` copy them in or embed `time/tzdata`).\n- **Go 1.25+ is cgroup-aware:** on Linux the default `GOMAXPROCS` is lowered to the cgroup CPU limit when that is below the CPU count, and is updated if the limit changes (Go 1.25 release notes). CPU *requests* are not considered. Memory limits are **not** read automatically: set `GOMEMLIMIT`.",
  ),
  deepDive: md(
    "### Build it yourself (conceptually)",
    "You can make a crude container with standard tools, which shows there is no magic:",
    fence(`# new PID, mount, UTS and network namespaces; fork so the shell becomes PID 1
sudo unshare --pid --mount --uts --net --fork --mount-proc bash
hostname sandbox      # only changes the hostname inside the UTS namespace
ps aux                # only this shell and ps: a fresh PID namespace
ip link               # only a loopback interface: a fresh network namespace`, 'bash'),
    "Add a cgroup (write limits into a new directory under `/sys/fs/cgroup` and move the PID into its `cgroup.procs`) and a root filesystem (`pivot_root` into an unpacked image), and you have the core of what runc does. Real runtimes also drop Linux capabilities, apply a seccomp syscall filter and an AppArmor/SELinux profile, which is why a container is more locked down than a plain `unshare`.",
    "### Why containers are a weaker boundary than VMs",
    "Every container shares the host kernel, so a kernel vulnerability reachable through an allowed syscall can cross the boundary. VMs isolate at the hardware-virtualization level. Sandboxed runtimes (gVisor, Kata Containers, Firecracker microVMs) exist for multi-tenant workloads that need both container ergonomics and a stronger boundary.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A containerized Go service in production',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser / mobile', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 280, y: 300, replicas: 2, config: { health: 'GET /readyz' } },
            { id: 'api', kind: 'go-service', label: 'orders (container)', x: 520, y: 300, replicas: 3, config: { image: 'orders:1.4.2 (distroless/static)', 'cpu.max': '1 CPU', 'memory.max': '256Mi', GOMEMLIMIT: '230MiB', stopSignal: 'SIGTERM, 30s grace' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 800, y: 300, replicas: 2, config: { role: 'primary + replica', volume: 'outside the container' } },
            { id: 'mon', kind: 'monitoring', label: 'Logs / metrics', x: 520, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http', label: 'to container port 8080' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e4', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'stdout logs + OTLP' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Request during a rolling restart',
              steps: [
                { edge: 'e1', note: 'TLS terminates at the load balancer.' },
                { edge: 'e2', note: 'Only containers whose /readyz passes receive traffic; one that got SIGTERM has failed readiness and is draining.' },
                { edge: 'e3', note: 'State lives in Postgres, never in the container filesystem, so any replica can serve any request.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each `orders` replica is the same immutable image with its own cgroup limits. Containers are disposable, so data lives in the database (on a volume or a managed service) and logs go to stdout for the platform to collect. The load balancer health check is what lets one container restart without failing users.",
    ),
  },
  tradeoffs: md(
    "### VMs vs containers vs serverless",
    "- **Virtual machines**: strongest isolation (separate kernel), any OS, full control. Cost: boot in tens of seconds, gigabytes of image, you patch the guest OS. Fit: untrusted multi-tenant code, workloads needing kernel modules or a different OS, legacy software.\n- **Containers**: process-level isolation, sub-second start, small images, the same artifact from laptop to production, dense packing on shared hosts. Cost: shared kernel (weaker boundary), and you now operate an orchestrator or a container platform. Fit: most stateless services, and in particular Go APIs and workers.\n- **Serverless functions** (Lambda, Cloud Run, Cloud Functions): no servers to manage, scale to zero, pay per request. Cost: cold starts, execution-time and payload limits, harder local testing, per-request pricing that can exceed a container at steady high load, vendor-specific glue. Fit: spiky or low-volume event handlers, glue code, scheduled jobs.",
    "There is no universal winner: a steady 2,000 req/s API is usually cheapest on containers; a webhook receiving 50 calls a day is cheapest as a function; a customer-supplied plugin should run in a VM or microVM sandbox. Many \"serverless\" platforms (Cloud Run, Fargate, Lambda container images) now run **your container image**, so a well-built image keeps options open.",
    "### scratch vs distroless vs a full base image",
    "`scratch` is empty: smallest, but you must add CA certificates, time zone data and a non-root user yourself, and there is no shell for debugging. `distroless/static` adds exactly those basics and a `nonroot` user. A full Debian/Alpine base gives you a shell and package manager, which helps debugging and hurts attack surface and image size. Prefer distroless for Go and debug with ephemeral debug containers (`kubectl debug`) instead of a shell in the image.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `in-flight request started
received terminated
new request refused: true
in-flight response: 200 done
Shutdown returned: <nil>
Serve returned: http: Server closed`,
  },
  walkthrough: [
    { lines: [16, 23], text: "A handler that simulates slow work. It signals `started` and then blocks on `release`, so the program can deliver `SIGTERM` at a moment when a request is **definitely** in flight. That is what makes the output deterministic without any `time.Sleep`." },
    { lines: [25, 35], text: "A real `http.Server` on a loopback port (`:0` lets the kernel pick a free port). `ReadHeaderTimeout` guards against slow clients. `RegisterOnShutdown` hooks are started by `Shutdown` right after it has closed the listeners, which we use as a reliable \"listener is closed\" signal." },
    { lines: [37, 38], text: "A container service would call `signal.Notify(sigCh, syscall.SIGTERM, os.Interrupt)`; without that, Go's default action for `SIGTERM` is to exit immediately. Here we simulate the signal by sending it into the channel ourselves." },
    { lines: [40, 52], text: "A client goroutine starts a request and the main goroutine waits until the handler is running." },
    { lines: [54, 56], text: "The runtime (Docker, kubelet) sends `SIGTERM`. `syscall.SIGTERM` prints as `terminated`." },
    { lines: [58, 61], text: "`Shutdown` gets a deadline (shorter than the platform's grace period, which is 30 s by default in Kubernetes). It closes listeners, closes idle connections, and waits for active ones to finish. It runs in a goroutine because it blocks until the in-flight request is done." },
    { lines: [63, 66], text: "Once the listener is closed, a **new** connection is refused (`ECONNREFUSED`). In a cluster you avoid users seeing this by failing readiness first so the load balancer stops sending traffic (next lesson)." },
    { lines: [68, 71], text: "The slow work finishes; the in-flight client still gets `200 done`. Only then does `Shutdown` return `nil`. `Serve` returned `http.ErrServerClosed` the moment shutdown began: that is the normal signal that shutdown has started, not an error to log as a crash." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'linux-processes' } },
    instructions: md(
      "**In the simulation:**",
      "1. Start a process and send `SIGTERM`. A process that handles it finishes its work and exits with status 0. Now send `SIGKILL` to a busy process: it vanishes immediately; nothing it was doing completes, and its exit status is 137 (128 + 9).\n2. Note the order a container runtime uses: `SIGTERM`, wait for the grace period, then `SIGKILL`. Anything not finished by the deadline is lost.",
      "**In the Go example (real execution):**",
      "1. Replace line 61 with `go func() { _ = ctx; shutdownErr <- srv.Close(); close(listenerClosed) }()` and run (`Close` does not run `RegisterOnShutdown` hooks, so we close `listenerClosed` by hand). `Close` closes active connections too: the in-flight line becomes `in-flight response: error: Get \"http://127.0.0.1:…/work\": EOF` (the exact text includes the random port). That is what users see when a service ignores graceful shutdown.\n2. Restore line 61 and change the timeout on line 58 from `10*time.Second` to `time.Millisecond`. Now `Shutdown` gives up while the handler is still blocked and the program prints `Shutdown returned: context deadline exceeded`. (The request itself still completes here because the program keeps running; in a container, the process would exit and `SIGKILL` would follow.) Choose the shutdown deadline as \"longest normal request\" and keep it below `terminationGracePeriodSeconds`.",
      "Why: a graceful stop is a cooperation between the platform (send `SIGTERM`, stop routing traffic, wait) and the program (stop accepting, finish what it started, exit before the deadline). Either side alone is not enough.",
    ),
  },
  production: md(
    "### A production Dockerfile for Go",
    fence(`# syntax=docker/dockerfile:1
FROM golang:1.27 AS build
WORKDIR /src
# Module files first: this layer stays cached until dependencies change.
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/server /server
EXPOSE 8080
ENTRYPOINT ["/server"]`, 'dockerfile'),
    "- **Exec-form `ENTRYPOINT [\"/server\"]`**, never the shell form `ENTRYPOINT /server`. The shell form runs `/bin/sh -c`, which becomes PID 1 and does not pass signals on (Dockerfile reference), so your program never sees `SIGTERM` and is `SIGKILL`ed after the grace period. (Distroless has no shell, so the shell form would not even start.)\n- **Non-root**: the `:nonroot` tag runs as UID 65532. Add a read-only root filesystem in the runtime config; write only to mounted volumes or `/tmp` volumes.\n- **Pin and scan**: pin the base image by digest in CI, rebuild regularly for CVE fixes, and scan images (`govulncheck` for Go code, an image scanner for OS packages).\n- **Tag immutably**: deploy `orders:1.4.2` or a digest, never `:latest`, so a rollback means something.",
    "### Resources and the Go runtime",
    "- **CPU**: with a CPU limit, Go 1.25+ sets the default `GOMAXPROCS` from the cgroup limit (only when the `go` line in `go.mod` is 1.25 or later, since these defaults are GODEBUG-controlled: `containermaxprocs`, `updatemaxprocs`). On older Go versions, `GOMAXPROCS` equals the node's CPU count and a 1-CPU-limited container on a 64-core node runs 64 Ps and gets throttled; `go.uber.org/automaxprocs` was the usual fix.\n- **Memory**: set `GOMEMLIMIT` to roughly 90% of the container memory limit (e.g. `memory.max` 256 MiB → `GOMEMLIMIT=230MiB`). The GC then works harder near the limit instead of letting the heap grow into an OOM kill. It is a soft limit (gc-guide): it cannot save a program whose live heap really exceeds the container.\n- **Observe throttling and OOMs**: alert on container restarts with reason `OOMKilled` and on CPU throttling metrics (`container_cpu_cfs_throttled_periods_total` in cAdvisor-based setups). Throttling shows up as latency spikes, not errors.",
    "### Twelve-factor behaviour",
    "Treat containers as disposable (12factor.net \"Disposability\"): fast start, graceful stop on `SIGTERM`, config from environment variables, logs as an event stream to stdout, no local state.",
  ),
  mistakes: [
    {
      title: 'Exiting on SIGTERM without draining requests',
      wrong: `func main() {
	srv := &http.Server{Addr: ":8080", Handler: mux}
	log.Fatal(srv.ListenAndServe()) // SIGTERM: process exits immediately
}`,
      right: `func main() {
	srv := &http.Server{Addr: ":8080", Handler: mux}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}`,
      explanation: "Go's default action for `SIGTERM` is to exit at once. Every deploy then cuts in-flight requests: clients see `EOF` or `connection reset by peer`, and non-idempotent operations may be half-done. Register for the signal and call `Shutdown` with a deadline shorter than the platform's grace period.",
    },
    {
      title: 'Shell-form ENTRYPOINT swallows the signal',
      wrong: `FROM alpine:3.22
COPY server /server
ENTRYPOINT /server`,
      right: `FROM gcr.io/distroless/static-debian13:nonroot
COPY server /server
ENTRYPOINT ["/server"]`,
      explanation: "The shell form runs `/bin/sh -c /server`. The shell is PID 1 and does not forward `SIGTERM`, so `docker stop` waits the full timeout (10 s by default) and Kubernetes waits `terminationGracePeriodSeconds`, then both `SIGKILL` the container. Symptom: every stop takes exactly the grace period and the container exits with code 137. Use the JSON exec form.",
    },
    {
      title: 'COPY . . before downloading modules (no build cache)',
      wrong: `COPY . .
RUN go mod download
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server`,
      right: `COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server`,
      explanation: "Each instruction's cache key includes the files it copied. With `COPY . .` first, editing any `.go` file invalidates the layer, so every build downloads all modules again. Copy the module files first so the download layer is reused until `go.mod`/`go.sum` change.",
    },
    {
      title: 'Building with cgo for a scratch or distroless/static image',
      wrong: `RUN go build -o /out/server ./cmd/server   # cgo may be enabled
FROM scratch
COPY --from=build /out/server /server`,
      right: `RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server
FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/server /server`,
      explanation: "When cgo is enabled and the build uses packages like `net` or `os/user`, the binary can be dynamically linked against glibc. In an empty image it then fails at start with `exec /server: no such file or directory`: the missing file is the dynamic loader, not your binary. Build with `CGO_ENABLED=0` (check with `file server` → \"statically linked\"). On `scratch` also add CA certificates for outbound TLS, or calls fail with `x509: certificate signed by unknown authority`.",
    },
  ],
  bestPractices: [
    "Build Go images in two stages: `golang:1.27` to compile with `CGO_ENABLED=0`, then copy only the binary into `distroless/static` (or `scratch` plus CA certs and tzdata).",
    "Handle `SIGTERM` with `signal.NotifyContext` and `http.Server.Shutdown`; finish within a deadline shorter than the platform's grace period, and treat `http.ErrServerClosed` as normal.",
    "Use the exec form for `ENTRYPOINT`, run as non-root, and keep the root filesystem read-only.",
    "Set CPU and memory limits deliberately; pair the memory limit with `GOMEMLIMIT` and rely on Go 1.25+ for cgroup-aware `GOMAXPROCS`.",
    "Keep containers stateless and disposable: state in databases or volumes, config in environment variables, logs to stdout.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A container's process can see only its own processes and network interfaces, but also cannot use more than 512 MiB of memory. Which kernel features provide these two properties?",
      options: [
        'cgroups for visibility, namespaces for the memory limit',
        'namespaces for visibility, cgroups for the memory limit',
        'A hypervisor for both',
        'overlayfs for visibility, seccomp for the memory limit',
      ],
      answer: 1,
      explanation: "Namespaces control what a process can **see** (PID, network, mount, UTS...). cgroups control how much it can **use** (`memory.max`, `cpu.max`, `pids.max`). No hypervisor is involved: containers share the host kernel. overlayfs builds the filesystem from layers; seccomp filters syscalls.",
    },
    {
      kind: 'predict',
      prompt: "`Shutdown` is called before `Serve`. What does this program print?",
      code: `package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
)

func main() {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	srv := &http.Server{}
	fmt.Println(srv.Shutdown(context.Background()))
	err = srv.Serve(ln)
	fmt.Println(err)
	fmt.Println(errors.Is(err, http.ErrServerClosed))
}`,
      answer: `<nil>
http: Server closed
true`,
      explanation: "Shutting down a server with nothing running succeeds (`<nil>`). After `Shutdown`, `Serve` refuses to start and returns `http.ErrServerClosed` (its message is `http: Server closed`). The same value is returned by a running `Serve` the moment `Shutdown` begins, which is why `main` must not treat it as a crash.",
    },
    {
      kind: 'findbug',
      prompt: "Users see `connection reset` errors during every deploy of this service, even though it handles SIGTERM. Which line causes it?",
      code: `func main() {
	srv := &http.Server{Addr: ":8080", Handler: newMux()}
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGTERM)
	go func() {
		<-sigCh
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		srv.Shutdown(ctx)
	}()
	if err := srv.ListenAndServe(); err != nil {
		log.Println(err)
	}
}`,
      bugLines: [11],
      explanation: "`ListenAndServe` returns `http.ErrServerClosed` **immediately** when `Shutdown` starts. `main` then logs it and returns, and when `main` returns the whole program exits, killing the goroutine that is still waiting for in-flight requests. `main` must wait for `Shutdown` to return (e.g. block on a channel the shutdown goroutine closes).",
    },
    {
      kind: 'mcq',
      prompt: "A Go 1.27 service runs on a 32-core node in a container with a CPU **limit** of 2 and a memory limit of 512 MiB, and no Go-specific env vars. Which statement is true?",
      options: [
        'GOMAXPROCS defaults to 32 and the GC targets 512 MiB automatically',
        'GOMAXPROCS defaults to 2, and the GC knows nothing about the 512 MiB limit unless GOMEMLIMIT is set',
        'GOMAXPROCS defaults to 2 and GOMEMLIMIT is set to 512 MiB automatically',
        'GOMAXPROCS defaults to the CPU request, which Kubernetes always sets equal to the limit',
      ],
      answer: 1,
      explanation: "Since Go 1.25, on Linux the default `GOMAXPROCS` respects the cgroup CPU bandwidth limit (the Kubernetes CPU *limit*; requests are not considered). There is no automatic memory equivalent: set `GOMEMLIMIT` yourself, a bit below the container limit.",
    },
  ],
  exercises: [
    {
      id: 'b6-containers-ex1',
      title: 'Graceful shutdown on SIGTERM',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Run(srv, ln, sig, grace)`, the core of every containerized Go server's `main`:",
        "- serve on `ln` in a goroutine;\n- if `Serve` fails on its own, return that error;\n- when a signal arrives on `sig`, call `srv.Shutdown` with a context that times out after `grace`;\n- return `nil` after a clean shutdown (`http.ErrServerClosed` from `Serve` is expected, not an error) and the context error if the grace period expires.",
        "The tests (real loopback HTTP) check that an in-flight request completes after the signal and that a request that outlives the grace period makes `Run` return `context.DeadlineExceeded`.",
      ),
      starter: runStarter,
      solution: runSolution,
      hints: [
        "Use a buffered `chan error` for the result of `srv.Serve(ln)` and a `select` over it and `sig`.",
        "`ctx, cancel := context.WithTimeout(context.Background(), grace)`; `defer cancel()`; then `if err := srv.Shutdown(ctx); err != nil { return err }`.",
        "After a successful `Shutdown`, receive from the serve channel and ignore `http.ErrServerClosed` with `errors.Is`.",
      ],
      check: { type: 'test', testCode: runTest },
      expectedOutputDescription: "`go test` passes `TestInFlightRequestCompletes` and `TestGracePeriodExpires`.",
    },
    {
      id: 'b6-containers-ex2',
      title: 'Read a cgroup CPU limit',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Inside a container, the CPU limit is the file `/sys/fs/cgroup/cpu.max`, containing `$MAX $PERIOD` in microseconds (e.g. `150000 100000` = 1.5 CPUs) or `max $PERIOD` for no limit (Linux cgroup v2 docs). Implement `ParseCPUMax(s)` returning the limit in CPUs and whether one is set.",
        "Accept a trailing newline. Return an error wrapping `ErrFormat` for anything that is not exactly two fields, a non-numeric value, or a zero period. (This is the same file the Go 1.25+ runtime reads to choose `GOMAXPROCS`.)",
      ),
      starter: cpuStarter,
      solution: cpuSolution,
      hints: [
        "`strings.Fields` splits on any whitespace and drops the trailing newline.",
        "Check the period first, then special-case `max` for the quota.",
        "Wrap with `fmt.Errorf(\"%w: ...\", ErrFormat, ...)` so `errors.Is(err, ErrFormat)` works.",
      ],
      check: { type: 'test', testCode: cpuTest },
      expectedOutputDescription: "`go test` passes `TestParseCPUMax` and `TestParseCPUMaxErrors`.",
    },
  ],
  realWorld: md(
    "- **Linux primitives**: namespaces and cgroups are documented in the Linux man pages (`namespaces(7)`, `cgroups(7)`) and the kernel's cgroup v2 guide, which defines `cpu.max` and `memory.max` exactly as used above.\n- **Open standards**: the Open Container Initiative's image and runtime specifications define the image format and what a runtime like runc must do, which is why an image built by Docker runs unchanged on containerd, CRI-O, Podman or a managed service.\n- **Go and containers**: the Go 1.25 release notes describe container-aware `GOMAXPROCS`; the Go GC guide describes `GOMEMLIMIT` and its use in containers. Before 1.25, Uber's open-source `automaxprocs` was the common workaround, a sign of how often CPU limits and Go's defaults collided in practice.\n- **Signals**: the Dockerfile reference documents that the shell form of `ENTRYPOINT` does not pass signals, and the Kubernetes Pod lifecycle docs describe the `SIGTERM` → grace period → `SIGKILL` sequence.",
  ),
  goConnection: {
    lessons: ['l1-flow-defer', 'l2-errors', 'l4-graceful-shutdown', 'l4-gomaxprocs', 'l5-graceful-shutdown', 'l7-docker-basics', 'l7-docker-multistage', 'l7-container-images', 'l7-container-runtime-tuning'],
    note: md(
      "The example is plain Go: `defer` for cleanup, errors compared with `errors.Is` (`http.ErrServerClosed`, `syscall.ECONNREFUSED`), channels to sequence goroutines, and `context.WithTimeout` to bound shutdown. The Go track's concurrency level covers signal-driven shutdown and `GOMAXPROCS`; Level 5 applies graceful shutdown to an HTTP API; Level 7's container lessons build, slim and tune real images for the same kind of service.",
    ),
  },
  summary: [
    'A container is a Linux process: namespaces restrict what it sees, cgroups limit what it uses, and it shares the host kernel.',
    'Images are stacks of content-addressed layers; order Dockerfile steps from least to most frequently changing to keep the build cache effective.',
    'For Go: CGO_ENABLED=0 static binary, multi-stage build, distroless/static or scratch, exec-form ENTRYPOINT, non-root.',
    'Platforms stop containers with SIGTERM, a grace period, then SIGKILL; Go exits immediately on SIGTERM unless you handle it and call Shutdown.',
    'Go 1.25+ derives GOMAXPROCS from the cgroup CPU limit; memory limits need GOMEMLIMIT set explicitly.',
    'VMs, containers and serverless trade isolation, startup time, operational effort and cost differently; pick per workload.',
  ],
  furtherReading: [
    { title: 'namespaces(7) — Linux manual page', url: 'https://man7.org/linux/man-pages/man7/namespaces.7.html', kind: 'official' },
    { title: 'Control Group v2 (cpu.max, memory.max)', url: 'https://docs.kernel.org/admin-guide/cgroup-v2.html', kind: 'official' },
    { title: 'Docker docs: multi-stage builds', url: 'https://docs.docker.com/build/building/multi-stage/', kind: 'official' },
    { title: 'Go 1.25 release notes: container-aware GOMAXPROCS', url: 'https://go.dev/doc/go1.25#container-aware-gomaxprocs', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector: memory limit', url: 'https://go.dev/doc/gc-guide#Memory_limit', kind: 'official' },
  ],
	thinking: {
		model: 'A container is not a small virtual machine; it is an ordinary process on a shared kernel wearing blinkers (namespaces) and a leash (cgroups). Most container surprises come from the process not knowing about its blinkers and leash: the signals it receives, the CPU and memory it may really use, the files it can see.',
		questions: [
			'Which process is PID 1, and does it receive SIGTERM directly or through a shell that swallows it?',
			'What CPU and memory limits apply, and does the Go runtime know about them (GOMAXPROCS, GOMEMLIMIT)?',
			'What does the image contain beyond the binary, and what does that add to size and attack surface?',
			'Which Dockerfile step invalidates the build cache on every commit?',
			'Does the process run as root, and does it need to write anywhere?',
		],
		approach: [
			'Build in stages: download modules first, then copy source and build a static binary (`CGO_ENABLED=0`).',
			'Copy only the binary (and CA certificates if needed) into a minimal base such as distroless/static, run as non-root.',
			'Use exec-form `ENTRYPOINT` so the Go process is PID 1 and receives signals.',
			'Handle SIGTERM with `signal.NotifyContext` and `http.Server.Shutdown`, finishing within the platform grace period.',
			'Set `GOMEMLIMIT` a little below the memory limit, and verify behaviour under the real limits, not on a laptop.',
		],
		rulesOfThumb: [
			'Order Dockerfile steps from least to most frequently changing; `go.mod` and `go.sum` before the source tree.',
			'A Go service image can usually be the binary plus a few megabytes; anything bigger deserves a reason.',
			'Containers share the host kernel; for untrusted code you need stronger isolation (VMs, gVisor-style sandboxes).',
			'Default to containers on a managed platform; choose VMs for kernel control or strong isolation, serverless for spiky, short work.',
		],
		misconceptions: [
			{ myth: 'A container is a lightweight VM with its own kernel.', reality: 'It is a host process with restricted views and limits; a kernel bug or a privileged container can affect the whole host.' },
		],
		models: ['one-owner-per-resource', 'blast-radius', 'what-if-it-fails'],
	},
}
