import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// publish mimics how the kubelet updates a ConfigMap volume: write the new
// files into a fresh hidden directory, then atomically swap the ..data
// symlink to point at it. Readers never see a half-written mix.
func publish(dir, version string, files map[string]string) {
	vdir := filepath.Join(dir, version)
	must(os.Mkdir(vdir, 0o755))
	for name, content := range files {
		must(os.WriteFile(filepath.Join(vdir, name), []byte(content), 0o644))
		link := filepath.Join(dir, name) // app.properties -> ..data/app.properties
		if _, err := os.Lstat(link); os.IsNotExist(err) {
			must(os.Symlink(filepath.Join("..data", name), link))
		}
	}
	old, _ := os.Readlink(filepath.Join(dir, "..data"))
	tmp := filepath.Join(dir, "..data_tmp")
	must(os.Symlink(version, tmp))
	must(os.Rename(tmp, filepath.Join(dir, "..data"))) // atomic on Linux
	if old != "" {
		must(os.RemoveAll(filepath.Join(dir, old))) // old version is garbage now
	}
}

// load parses key=value lines, as a service would read a mounted file.
func load(path string) map[string]string {
	f, err := os.Open(path)
	must(err)
	defer f.Close()
	cfg := map[string]string{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		k, v, ok := strings.Cut(sc.Text(), "=")
		if ok {
			cfg[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	must(sc.Err())
	return cfg
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}

func main() {
	dir, err := os.MkdirTemp("", "configmap")
	must(err)
	defer os.RemoveAll(dir)

	// Environment variables are read once, at container start.
	os.Setenv("LOG_LEVEL", "info")
	envLevel := os.Getenv("LOG_LEVEL")

	publish(dir, "..v1", map[string]string{"app.properties": "log_level=info\\nmax_conns=20\\n"})
	path := filepath.Join(dir, "app.properties")
	cfg := load(path)
	seen, _ := os.Readlink(filepath.Join(dir, "..data"))
	fmt.Println("start:", seen, cfg["log_level"], cfg["max_conns"])

	// Someone runs kubectl apply with a new ConfigMap; the kubelet syncs it.
	publish(dir, "..v2", map[string]string{"app.properties": "log_level=debug\\nmax_conns=50\\n"})

	// The watcher compares the ..data target instead of polling file contents.
	if now, _ := os.Readlink(filepath.Join(dir, "..data")); now != seen {
		cfg = load(path)
		fmt.Println("reload:", now, cfg["log_level"], cfg["max_conns"])
	}
	fmt.Println("env var still:", envLevel)

	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		fmt.Println(" ", e.Name(), e.Type()&os.ModeSymlink != 0)
	}
}
`

const reloadStarter = `package main

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

var ErrInvalid = errors.New("invalid config")

type Config struct {
	Port     int
	LogLevel string
}

// Parse reads "key=value" lines. Blank lines and lines starting with # are
// ignored. Both keys are required: port (1-65535) and log_level (debug, info,
// warn or error). Unknown keys are an error. Errors wrap ErrInvalid.
func Parse(b []byte) (Config, error) {
	// TODO: parse and validate.
	_, _, _ = strings.Cut, strconv.Atoi, fmt.Errorf
	return Config{}, nil
}

// Store holds the current config. Reload reads and parses new contents; on
// any error it keeps the previous config and returns the error.
type Store struct {
	mu     sync.RWMutex
	cur    Config
	loaded bool
}

func (s *Store) Reload(read func() ([]byte, error)) error {
	// TODO: read, parse, and swap only on success.
	return nil
}

// Current returns the config and whether one has ever been loaded.
func (s *Store) Current() (Config, bool) {
	// TODO
	return Config{}, false
}

// Readiness: 503 "no config\\n" until a config has loaded, then 200 "ready\\n".
func (s *Store) Readiness() http.Handler {
	// TODO: 503 "no config" until loaded, then 200 "ready".
	return http.NotFoundHandler()
}

func main() {
	var s Store
	fmt.Println(s.Reload(func() ([]byte, error) { return []byte("port=8080\\nlog_level=info\\n"), nil }))
	fmt.Println(s.Current())
}
`

const reloadSolution = `package main

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

var ErrInvalid = errors.New("invalid config")

type Config struct {
	Port     int
	LogLevel string
}

// Parse reads "key=value" lines. Blank lines and lines starting with # are
// ignored. Both keys are required: port (1-65535) and log_level (debug, info,
// warn or error). Unknown keys are an error. Errors wrap ErrInvalid.
func Parse(b []byte) (Config, error) {
	var c Config
	seen := map[string]bool{}
	for _, line := range strings.Split(string(b), "\\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		k, v = strings.TrimSpace(k), strings.TrimSpace(v)
		if !ok {
			return Config{}, fmt.Errorf("%w: %q is not key=value", ErrInvalid, line)
		}
		switch k {
		case "port":
			p, err := strconv.Atoi(v)
			if err != nil || p < 1 || p > 65535 {
				return Config{}, fmt.Errorf("%w: port %q", ErrInvalid, v)
			}
			c.Port = p
		case "log_level":
			switch v {
			case "debug", "info", "warn", "error":
				c.LogLevel = v
			default:
				return Config{}, fmt.Errorf("%w: log_level %q", ErrInvalid, v)
			}
		default:
			return Config{}, fmt.Errorf("%w: unknown key %q", ErrInvalid, k)
		}
		seen[k] = true
	}
	if !seen["port"] || !seen["log_level"] {
		return Config{}, fmt.Errorf("%w: port and log_level are required", ErrInvalid)
	}
	return c, nil
}

// Store holds the current config. Reload reads and parses new contents; on
// any error it keeps the previous config and returns the error.
type Store struct {
	mu     sync.RWMutex
	cur    Config
	loaded bool
}

func (s *Store) Reload(read func() ([]byte, error)) error {
	b, err := read()
	if err != nil {
		return err
	}
	c, err := Parse(b)
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.cur, s.loaded = c, true
	s.mu.Unlock()
	return nil
}

// Current returns the config and whether one has ever been loaded.
func (s *Store) Current() (Config, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cur, s.loaded
}

// Readiness: 503 "no config\\n" until a config has loaded, then 200 "ready\\n".
func (s *Store) Readiness() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.Current(); !ok {
			http.Error(w, "no config", http.StatusServiceUnavailable)
			return
		}
		fmt.Fprintln(w, "ready")
	})
}

func main() {
	var s Store
	fmt.Println(s.Reload(func() ([]byte, error) { return []byte("port=8080\\nlog_level=info\\n"), nil }))
	fmt.Println(s.Current())
}
`

const reloadTest = `package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func contents(s string) func() ([]byte, error) {
	return func() ([]byte, error) { return []byte(s), nil }
}

func TestParse(t *testing.T) {
	c, err := Parse([]byte("# mounted from ConfigMap app\\nport = 9090\\n\\nlog_level=debug\\n"))
	if err != nil || c != (Config{Port: 9090, LogLevel: "debug"}) {
		t.Fatalf("Parse = %+v, %v; want {9090 debug}, nil", c, err)
	}
	for _, bad := range []string{
		"", "port=8080", "log_level=info", "port=0\\nlog_level=info", "port=70000\\nlog_level=info",
		"port=http\\nlog_level=info", "port=8080\\nlog_level=verbose", "port=8080\\nlog_level=info\\ncolour=blue",
		"port 8080\\nlog_level=info",
	} {
		if _, err := Parse([]byte(bad)); !errors.Is(err, ErrInvalid) {
			t.Errorf("Parse(%q) error = %v, want ErrInvalid", bad, err)
		}
	}
}

func TestReloadKeepsLastGood(t *testing.T) {
	var s Store
	if _, ok := s.Current(); ok {
		t.Fatal("Current reports a config before any load")
	}
	if err := s.Reload(contents("port=8080\\nlog_level=info")); err != nil {
		t.Fatalf("first reload: %v", err)
	}
	if err := s.Reload(contents("port=8080\\nlog_level=LOUD")); !errors.Is(err, ErrInvalid) {
		t.Fatalf("bad reload error = %v, want ErrInvalid", err)
	}
	ioErr := errors.New("read failed")
	if err := s.Reload(func() ([]byte, error) { return nil, ioErr }); !errors.Is(err, ioErr) {
		t.Fatalf("read error = %v, want it returned", err)
	}
	if c, ok := s.Current(); !ok || c != (Config{8080, "info"}) {
		t.Fatalf("after bad reloads Current = %+v, %v; want last good {8080 info}", c, ok)
	}
	if err := s.Reload(contents("log_level=warn\\nport=8081")); err != nil {
		t.Fatalf("good reload: %v", err)
	}
	if c, _ := s.Current(); c != (Config{8081, "warn"}) {
		t.Fatalf("Current = %+v, want {8081 warn}", c)
	}
}

func TestReadiness(t *testing.T) {
	var s Store
	get := func() (int, string) {
		rec := httptest.NewRecorder()
		s.Readiness().ServeHTTP(rec, httptest.NewRequest("GET", "/readyz", nil))
		return rec.Code, rec.Body.String()
	}
	if code, body := get(); code != http.StatusServiceUnavailable || body != "no config\\n" {
		t.Fatalf("before load: %d %q, want 503 \\"no config\\\\n\\"", code, body)
	}
	s.Reload(contents("port=1\\nlog_level=x")) // invalid: still not ready
	if code, _ := get(); code != http.StatusServiceUnavailable {
		t.Fatalf("after invalid first load: %d, want 503", code)
	}
	s.Reload(contents("port=8080\\nlog_level=error"))
	if code, body := get(); code != http.StatusOK || body != "ready\\n" {
		t.Fatalf("after load: %d %q, want 200 \\"ready\\\\n\\"", code, body)
	}
}
`

const qosStarter = `package main

import "fmt"

// Resources of one container. 0 means "not set". CPU in millicores, memory in bytes.
type Resources struct {
	CPUReq, CPULim int64
	MemReq, MemLim int64
}

// QoSClass returns "Guaranteed", "Burstable" or "BestEffort" for a pod with
// these containers, following the Kubernetes rules:
//   - a request that is unset but has a limit defaults to the limit;
//   - Guaranteed: EVERY container has CPU and memory limits, and requests equal to them;
//   - BestEffort: NO container sets any request or limit;
//   - Burstable: everything else.
func QoSClass(containers []Resources) string {
	// TODO
	return ""
}

func main() {
	fmt.Println(QoSClass([]Resources{{CPUReq: 250, MemReq: 256 << 20, MemLim: 256 << 20}}))
}
`

const qosSolution = `package main

import "fmt"

// Resources of one container. 0 means "not set". CPU in millicores, memory in bytes.
type Resources struct {
	CPUReq, CPULim int64
	MemReq, MemLim int64
}

// QoSClass returns "Guaranteed", "Burstable" or "BestEffort" for a pod with
// these containers, following the Kubernetes rules:
//   - a request that is unset but has a limit defaults to the limit;
//   - Guaranteed: EVERY container has CPU and memory limits, and requests equal to them;
//   - BestEffort: NO container sets any request or limit;
//   - Burstable: everything else.
func QoSClass(containers []Resources) string {
	anySet, all := false, len(containers) > 0
	for _, c := range containers {
		if c.CPUReq == 0 {
			c.CPUReq = c.CPULim
		}
		if c.MemReq == 0 {
			c.MemReq = c.MemLim
		}
		if c.CPUReq != 0 || c.CPULim != 0 || c.MemReq != 0 || c.MemLim != 0 {
			anySet = true
		}
		if c.CPULim == 0 || c.MemLim == 0 || c.CPUReq != c.CPULim || c.MemReq != c.MemLim {
			all = false
		}
	}
	switch {
	case all:
		return "Guaranteed"
	case !anySet:
		return "BestEffort"
	default:
		return "Burstable"
	}
}

func main() {
	fmt.Println(QoSClass([]Resources{{CPUReq: 250, MemReq: 256 << 20, MemLim: 256 << 20}}))
}
`

const qosTest = `package main

import "testing"

const mi = int64(1) << 20

func TestQoSClass(t *testing.T) {
	g := Resources{CPUReq: 500, CPULim: 500, MemReq: 256 * mi, MemLim: 256 * mi}
	tests := []struct {
		name string
		in   []Resources
		want string
	}{
		{"requests equal limits", []Resources{g}, "Guaranteed"},
		{"limits only (requests default to limits)", []Resources{{CPULim: 1000, MemLim: 512 * mi}}, "Guaranteed"},
		{"two guaranteed containers", []Resources{g, g}, "Guaranteed"},
		{"nothing set", []Resources{{}}, "BestEffort"},
		{"nothing set in any container", []Resources{{}, {}}, "BestEffort"},
		{"request below limit", []Resources{{CPUReq: 250, CPULim: 500, MemReq: 256 * mi, MemLim: 256 * mi}}, "Burstable"},
		{"memory limit but no cpu", []Resources{{MemReq: 256 * mi, MemLim: 256 * mi}}, "Burstable"},
		{"requests only", []Resources{{CPUReq: 100, MemReq: 64 * mi}}, "Burstable"},
		{"one sidecar without resources", []Resources{g, {}}, "Burstable"},
	}
	for _, tt := range tests {
		if got := QoSClass(tt.in); got != tt.want {
			t.Errorf("%s: QoSClass = %q, want %q", tt.name, got, tt.want)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-k8s-config-probes',
  moduleId: 'b6-m3-kubernetes',
  title: 'Configuration, secrets, probes and resources',
  minutes: 16,
  glossary: ['sd-configmap', 'sd-k8s-secret', 'sd-probe', 'sd-resource-requests-limits', 'sd-qos-class', 'sd-health-check', 'sd-cgroup'],
  objectives: [
    'Inject configuration with ConfigMaps as environment variables or mounted files, and know which ones update live',
    'Explain what a Kubernetes Secret does and does not protect, and how to harden it',
    'Choose startup, liveness and readiness probes and their timings for a Go service',
    'Set CPU and memory requests and limits, predict the QoS class, and diagnose OOMKilled and CPU throttling',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "The same image should run in development, staging and production (twelve-factor: strict separation of config from code). Kubernetes gives you two objects for the difference between environments: **ConfigMaps** for ordinary settings and **Secrets** for credentials. It gives you **probes** so the platform can tell whether your process is starting, alive or ready, and **requests and limits** so it can place your pod and stop it from starving its neighbours.",
    "Each of these is a contract between the platform and your Go program. Get it wrong and the symptoms are confusing: config changes that never arrive, a pod restarted every few minutes by its own health check, a container killed with exit code 137 while the Go heap looked small. The pods/Deployments/Services lesson introduced probes; this one covers how to configure all four pieces well.",
  ),
  analogy: md(
    "A pod is a new employee. The **ConfigMap** is the team handbook taped to the wall: anyone may read it and it may be updated in place. The **Secret** is the key to the supply cupboard: handed over in an envelope, but if the envelope is left on a desk (an unencrypted etcd, a log line) anyone can copy it. The **startup probe** is the probation period, the **readiness probe** is \"are you taking calls right now?\", and the **liveness probe** is \"are you still breathing?\". **Requests** are the desk you are guaranteed; **limits** are the most space you may ever occupy before facilities removes you (memory) or slows you down (CPU).",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'pods' } },
    caption: md(
      "Simulation (model). A pod with init containers, a sidecar, the app container and a shared volume. Tick through the kubelet's probes: while the startup probe has not passed, liveness and readiness are not run; a failing readiness probe removes the pod from the Service's endpoints without restarting it; a failing liveness probe restarts the container.",
    ),
  },
  internals: md(
    "### ConfigMaps: env vars or files",
    "A ConfigMap is a map of string keys to values (at most 1 MiB in total). A pod consumes it in one of two ways:",
    fence(`apiVersion: v1
kind: ConfigMap
metadata:
  name: orders-config
data:
  LOG_LEVEL: info
  app.properties: |
    max_conns=20
    feature.new_checkout=false
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
spec:
  replicas: 3
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
    spec:
      containers:
        - name: orders
          image: registry.example.com/orders:1.5.0
          env:
            - name: LOG_LEVEL            # read once, at container start
              valueFrom:
                configMapKeyRef:
                  name: orders-config
                  key: LOG_LEVEL
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: orders-db
                  key: password
          volumeMounts:
            - name: config               # files, updated in place
              mountPath: /etc/orders
              readOnly: true
      volumes:
        - name: config
          configMap:
            name: orders-config`, 'yaml'),
    "- **Environment variables** are fixed when the container starts. Changing the ConfigMap does nothing until the pod is replaced (a rollout).\n- **Mounted files** are updated by the kubelet after a delay (its sync period plus cache propagation, typically up to a minute or so). The kubelet writes the new version into a fresh hidden directory and atomically swaps a `..data` symlink, so a reader sees either the old files or the new ones, never a mix. Files mounted with `subPath` are **not** updated.\n- Marking a ConfigMap or Secret `immutable: true` disables updates (and the kubelet's watch on it), which protects against accidental changes and reduces API server load. To change it, create a new one with a new name and roll out.",
    "### Secrets",
    "A Secret is structured like a ConfigMap but meant for confidential data, and Kubernetes treats it a little more carefully: it can be mounted on tmpfs, is sent only to nodes running pods that use it, and can be restricted separately with RBAC. But the values are only **base64-encoded**, which is an encoding, not encryption, and by default they are stored **unencrypted in etcd**. Anyone who can create a pod in the namespace can mount any Secret in it. Hardening: enable encryption at rest for Secrets (ideally with a KMS provider), restrict `get`/`list` on Secrets with RBAC, prefer mounted files over env vars (env vars leak into crash dumps, `/proc/<pid>/environ` and child processes), or fetch from an external secret manager.",
    "### Probes",
    "The kubelet runs probes (`httpGet`, `tcpSocket`, `grpc` or `exec`) every `periodSeconds` (default 10) with a `timeoutSeconds` (default 1) and acts after `failureThreshold` (default 3) consecutive failures:",
    "- **startupProbe** gates the other two. A slow-starting service gets `failureThreshold × periodSeconds` to come up without liveness killing it.\n- **livenessProbe** answers \"is this process wedged beyond repair?\". Failure **restarts the container**. Check only the process itself (can the HTTP server answer?), never dependencies: a database outage would otherwise restart every replica at once.\n- **readinessProbe** answers \"should this pod receive traffic now?\". Failure removes it from Service endpoints and nothing else. Fail it during startup until config and connections are ready, during overload if you want to shed load, and right after `SIGTERM` while draining.",
    "### Requests, limits and QoS",
    "- **Requests** are what the scheduler reserves (previous lesson). **Limits** are enforced by cgroups at run time.\n- **CPU over the limit is throttled** (the container waits for the next CFS period): it shows up as latency, never as a crash.\n- **Memory over the limit is fatal**: the kernel OOM-kills the process. The container's last state shows `reason: OOMKilled`, exit code **137** (128 + `SIGKILL`'s 9), and the kubelet restarts it with exponential backoff (`CrashLoopBackOff` if it keeps happening).\n- The **QoS class** follows from the numbers: `Guaranteed` when every container has CPU and memory limits with requests equal to them; `BestEffort` when no container sets any request or limit; `Burstable` otherwise. Under node memory pressure the kubelet evicts `BestEffort` pods first, then `Burstable` pods using more than they requested.",
    "### Go-specific settings",
    "Go 1.25+ derives `GOMAXPROCS` from the CPU **limit**; memory needs `GOMEMLIMIT`, about 90% of the memory limit. You can derive it in the manifest with the downward API (`resourceFieldRef: {resource: limits.memory}` exposes the limit in bytes, and `GOMEMLIMIT` accepts a plain byte count) and lower it slightly in code, or simply set it alongside the limit.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `start: ..v1 info 20
reload: ..v2 debug 50
env var still: info
  ..data true
  ..v2 false
  app.properties true`,
  },
  walkthrough: [
    { lines: [11, 23], text: "`publish` reproduces the layout the kubelet uses for a ConfigMap volume (in a temp directory, since this runs in a sandbox). New contents go into a fresh hidden directory; the user-visible `app.properties` is a symlink to `..data/app.properties`. The real directory names are timestamps like `..2026_12_23_10_00_00.123456789`." },
    { lines: [24, 31], text: "The switch is a single `rename(2)` of a temporary symlink over `..data`, which is atomic on Linux. Any reader opening `app.properties` resolves to the complete old version or the complete new one. The old directory is then removed." },
    { lines: [61, 63], text: "An environment variable is copied into the process at start. Nothing the kubelet does later can change it: config from env vars needs a rollout." },
    { lines: [65, 69], text: "Initial load from the mounted file; we remember which version (`..data` target) we loaded." },
    { lines: [71, 78], text: "After the ConfigMap changes, a reload loop notices that `..data` points somewhere new and re-reads the file. Real services poll like this on a timer, or use inotify (via a library such as fsnotify) and watch the directory, because the file itself is never written in place: it is the symlink that changes." },
    { lines: [81, 84], text: "The final layout: the `..data` symlink, the current version directory, and the stable symlinked file names your program opens." },
  ],
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where configuration and secrets come from',
        design: {
          nodes: [
            { id: 'git', kind: 'client', label: 'Git (manifests)', x: 100, y: 140 },
            { id: 'api', kind: 'kube-apiserver', label: 'kube-apiserver', x: 380, y: 140, replicas: 3, config: { rbac: 'secrets: get only for orders SA' } },
            { id: 'etcd', kind: 'etcd', label: 'etcd (cluster state)', x: 380, y: 400, replicas: 3, config: { secretsAtRest: 'encrypted with KMS provider' } },
            { id: 'vault', kind: 'secret-manager', label: 'External secret manager', x: 700, y: 470, config: { rotation: 'automatic', audit: 'every read logged' } },
            { id: 'orders', kind: 'go-service', label: 'orders pod', x: 700, y: 270, replicas: 3, config: { '/etc/orders': 'ConfigMap volume (live updates)', DB_PASSWORD: 'Secret file at /var/run/secrets/db', GOMEMLIMIT: '230MiB', 'limits.memory': '256Mi' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 920, y: 270 },
          ],
          edges: [
            { id: 'e1', from: 'git', to: 'api', protocol: 'https', label: 'kubectl apply / GitOps' },
            { id: 'e5', from: 'api', to: 'etcd', protocol: 'grpc', label: 'stores objects (only reader/writer)' },
            { id: 'e2', from: 'orders', to: 'api', protocol: 'https', label: 'kubelet reads ConfigMap + Secret, mounts them' },
            { id: 'e3', from: 'orders', to: 'vault', protocol: 'https', label: 'or fetched at start / by an operator' },
            { id: 'e4', from: 'orders', to: 'db', protocol: 'sql' },
          ],
        },
      },
    },
    caption: md(
      "Configuration lives in Git and reaches pods through the API server, which is the only component that reads and writes etcd, where the objects are stored. Secrets either live in Kubernetes Secrets (encrypted at rest in etcd, tightly scoped by RBAC on the API server) or in an external secret manager that the pod or an operator reads. Never put secret values in the Git repository in plain text.",
    ),
  },
  tradeoffs: md(
    "### Env vars vs mounted files",
    "- **Env vars**: simplest to read in Go (`os.Getenv`), visible in `kubectl describe`, and changes are deliberate because they need a rollout. Bad for secrets (leak into crash output and child processes) and for anything you want to change without restarting.\n- **Mounted files**: live updates and better for secrets; cost: your program must watch and reload safely (validate first, keep the last good config), and different replicas may briefly run different versions.",
    "Many teams choose **immutable config + rollout** for everything that matters: a new ConfigMap name per change (Kustomize's `configMapGenerator` does this by hashing the content), so a bad config rolls out gradually with readiness gating it, and rolls back like code.",
    "### Limits",
    "- **Memory limit = request** gives predictable behaviour and `Guaranteed` QoS if CPU matches too; nodes are packed less densely.\n- **CPU limits** prevent noisy neighbours but cause throttling even when the node has idle CPU. Some teams set CPU requests without CPU limits for latency-sensitive services and rely on requests for fair sharing; others need limits for cost or multi-tenant isolation. There is no universal answer: measure throttling and latency.",
  ),
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'pods' } },
    instructions: md(
      "**In the simulation:**",
      "1. Drag **app start-up time** up: the startup probe keeps failing while the app warms up, and liveness and readiness are not run yet, so nothing restarts the container. Only if start-up exceeds the startup probe's window is the container restarted.\n2. Toggle **database down**: `/readyz` returns 503, the pod leaves the Service endpoints, and it is **not** restarted. Then toggle **app deadlocks** instead: probes time out, liveness fails three times, and the kubelet restarts the container. Which of the two would you want during a database outage, and why?",
      "**In the Go example (real execution):**",
      "1. Change the second `publish` call (line 72) to reuse `\"..v1\"`: the program panics because the version directory already exists. The kubelet writes every update to a new timestamped directory for exactly this reason: the old version stays intact until the symlink swap.\n2. Add `fmt.Println(os.Environ())` at the end of `main`. Every environment variable, including any secret passed as one, is one debug print or crash dump away from the logs, which is why secrets are better mounted as files.",
  ),
  },
  production: md(
    "- **Probe settings for a typical Go API**: `startupProbe` on `/healthz` with `periodSeconds: 2, failureThreshold: 30` (60 s to start); `livenessProbe` on `/healthz` with defaults; `readinessProbe` on `/readyz` with `periodSeconds: 5`. Keep probe handlers cheap and dependency-free (liveness) or using cached dependency state (readiness).\n- **Restart loops**: `kubectl describe pod` shows `Last State: Terminated, Reason: OOMKilled, Exit Code: 137` or `Liveness probe failed`. Alert on restart counts, not just on pods being down.\n- **Memory**: set `limits.memory` and `GOMEMLIMIT` together; size from real peak usage plus headroom. A Go service at 200 MiB live heap with the default `GOGC=100` can need about twice that before a GC cycle without a memory limit.\n- **Secrets**: enable encryption at rest, restrict RBAC, rotate credentials (file mounts let you rotate without a restart if the program re-reads them), and never log config structs that contain secrets.\n- **Config reloads**: validate before swapping, keep the last good config, expose the loaded config version as a metric or in `/readyz` output, and fail readiness at startup until the first valid load.",
  ),
  mistakes: [
    {
      title: 'GOMEMLIMIT above the container memory limit',
      wrong: `resources:
  limits:
    memory: 256Mi
env:
  - name: GOMEMLIMIT
    value: 512MiB`,
      right: `resources:
  requests:
    memory: 256Mi
  limits:
    memory: 256Mi
env:
  - name: GOMEMLIMIT
    value: 230MiB`,
      explanation: "The GC only starts working hard near `GOMEMLIMIT`; the kernel kills the process at the cgroup limit first, so the soft limit never helps. Keep `GOMEMLIMIT` around 90% of the container limit (it covers the Go runtime's memory, not memory used by cgo or other processes in the container).",
    },
    {
      title: 'Expecting env vars or subPath files to pick up ConfigMap changes',
      explanation: "Environment variables are set once at container start, and files mounted with `subPath` are copied, not linked. Neither ever changes. Either mount the whole ConfigMap as a directory and reload, or treat config as immutable and trigger a rollout on change (for example with a content hash in the ConfigMap name or a pod-template annotation).",
    },
    {
      title: 'Treating base64 as protection',
      wrong: `# committed to Git
apiVersion: v1
kind: Secret
metadata:
  name: orders-db
data:
  password: aHVudGVyMg==   # "hunter2"`,
      explanation: "Base64 is reversible by anyone (`base64 -d`). A Secret manifest in Git is a leaked password. Keep secret values out of Git (an external secret manager, or encrypted with a tool such as Sealed Secrets or SOPS), enable encryption at rest in etcd, and limit who can read Secrets.",
    },
    {
      title: 'A liveness probe with no startup probe on a slow starter',
      explanation: "With defaults, liveness fails after about 30 s (3 failures × 10 s). A service that needs 45 s to warm a cache is killed before it ever becomes healthy, forever. Add a `startupProbe` with a generous `failureThreshold × periodSeconds` instead of inflating `initialDelaySeconds`, which also delays detection of later hangs.",
    },
  ],
  bestPractices: [
    "Same image everywhere; everything environment-specific in ConfigMaps and Secrets.",
    "Prefer mounted files for secrets and for config you want to change live; reload by validating the new contents and keeping the last good config.",
    "Never trust Secret defaults: encryption at rest, tight RBAC, no secret values in Git or logs.",
    "Use startup + liveness (process only) + readiness (can serve now), each with its own endpoint and timings.",
    "Set memory request = limit for predictable behaviour, pair it with GOMEMLIMIT, and decide on CPU limits deliberately by measuring throttling.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "You edit a ConfigMap. Pod A reads `LOG_LEVEL` from it as an env var; pod B mounts it as a volume at `/etc/app`; pod C mounts one key with `subPath`. Without restarting anything, who sees the new value?",
      options: ['All three, within a minute', 'Only pod B, after the kubelet syncs the volume', 'Only pods B and C', 'None of them until a rollout'],
      answer: 1,
      explanation: "Only a whole-ConfigMap volume is updated in place (eventually, via the atomic `..data` swap). Env vars are fixed at container start and `subPath` mounts never receive updates.",
    },
    {
      kind: 'predict',
      prompt: "Container exit codes for signals follow the shell convention. What does this print?",
      code: `package main

import (
	"fmt"
	"syscall"
)

func main() {
	// A shell reports "killed by signal N" as exit status 128+N.
	fmt.Println(128+int(syscall.SIGKILL), syscall.SIGKILL)
	fmt.Println(128+int(syscall.SIGTERM), syscall.SIGTERM)
}
`,
      answer: `137 killed
143 terminated`,
      explanation: "`SIGKILL` is 9 and `SIGTERM` is 15, so a process killed by them exits with 137 and 143. Exit code 137 with reason `OOMKilled` means the memory limit was hit; 137 without it usually means the grace period expired and the kubelet (or Docker) sent `SIGKILL`.",
    },
    {
      kind: 'mcq',
      prompt: "A pod has two containers. The app sets CPU and memory requests equal to its limits; the logging sidecar sets nothing. What is the pod's QoS class?",
      options: ['Guaranteed', 'Burstable', 'BestEffort', 'It depends on the node'],
      answer: 1,
      explanation: "`Guaranteed` requires **every** container to have CPU and memory limits with equal requests. One container sets resources, so the pod is not `BestEffort` either: it is `Burstable`.",
    },
    {
      kind: 'findbug',
      prompt: "During a database outage, every replica of this service restarts over and over, and the outage turns into a full service outage even after the database returns. Which line causes it?",
      code: `livenessProbe:
  httpGet:
    path: /healthz/deep      # pings PostgreSQL and Redis
    port: 8080
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:
  httpGet:
    path: /readyz
    port: 8080`,
      bugLines: [3],
      explanation: "Liveness should only ask whether the process itself is healthy. A dependency check in liveness makes every replica restart when the shared dependency fails, adding cold starts and a thundering herd of reconnects on recovery. Point liveness at a shallow `/healthz`; let readiness (or the handlers themselves) reflect dependency trouble.",
    },
  ],
  exercises: [
    {
      id: 'b6-k8s-config-ex1',
      title: 'Reload mounted config safely',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the config side of a service that reads a mounted ConfigMap file. The file contents are injected as a `read` function so the tests need no real files.",
        "- `Parse(b)`: `key=value` lines; ignore blank lines and `#` comments; trim spaces. Require `port` (1-65535) and `log_level` (`debug`, `info`, `warn` or `error`). Unknown keys, a line without `=`, or a missing key: an error wrapping `ErrInvalid`.\n- `Reload(read)`: call `read`, parse, and only on success replace the current config. On any error keep the previous config and return the error.\n- `Current()`: the config and whether any config has been loaded.\n- `Readiness()`: `503` with `no config` (via `http.Error`) until a config has loaded, then `200` with body `ready\\n`.",
      ),
      starter: reloadStarter,
      solution: reloadSolution,
      hints: [
        "`strings.Cut(line, \"=\")` splits a line and tells you if `=` was present.",
        "Track which keys you saw in a `map[string]bool` and check both at the end.",
        "In `Reload`, return early on errors before taking the lock; assign `s.cur` and `s.loaded` together under `s.mu.Lock()`.",
      ],
      check: { type: 'test', testCode: reloadTest },
      expectedOutputDescription: "`go test` passes `TestParse`, `TestReloadKeepsLastGood` and `TestReadiness`.",
    },
    {
      id: 'b6-k8s-config-ex2',
      title: 'Predict the QoS class',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Implement `QoSClass(containers)` using the Kubernetes rules: an unset request with a limit defaults to the limit; `Guaranteed` if every container has CPU and memory limits and requests equal to them; `BestEffort` if no container sets any request or limit; otherwise `Burstable`.",
      ),
      starter: qosStarter,
      solution: qosSolution,
      hints: [
        "Apply the defaulting rule to a copy of each container first (the loop variable is already a copy).",
        "Track two booleans across containers: \"any value set anywhere\" and \"all containers guaranteed\".",
      ],
      check: { type: 'test', testCode: qosTest },
      expectedOutputDescription: "`go test` passes `TestQoSClass`.",
    },
  ],
  realWorld: md(
    "- **Documented behaviour**: the Kubernetes ConfigMap page documents that mounted ConfigMaps are updated eventually while env vars and `subPath` mounts are not; the Secret page and \"Good practices for Kubernetes Secrets\" state that Secrets are stored unencrypted in etcd by default and recommend encryption at rest and least-privilege RBAC; the \"Pod Quality of Service Classes\" page defines the three classes used in the exercise.\n- **Common patterns**: teams commonly pair Kubernetes with an external secret manager (HashiCorp Vault, AWS Secrets Manager, Google Secret Manager) through an operator or CSI driver, and generate ConfigMap names from content hashes (Kustomize) so config changes roll out like code.\n- **Go in containers**: the Go GC guide recommends a memory limit when running in a container with a known memory budget, which is the reason for the `GOMEMLIMIT` pairing above.",
  ),
  goConnection: {
    lessons: ['l5-configuration', 'l5-env-vars', 'l7-secrets', 'l7-k8s-probes-shutdown', 'l7-container-runtime-tuning', 'l6-gc-tuning', 'l4-rwmutex'],
    note: md(
      "Reading config is plain Go: `os.Getenv` for env vars, `os.ReadFile` plus a parser for mounted files, and a `sync.RWMutex` (or `atomic.Pointer[Config]`) so request handlers read the current config while a reload goroutine swaps it. The readiness handler is an ordinary `http.Handler`. Level 5 covers configuration loading; Level 7 covers secrets handling and tuning `GOMEMLIMIT` for containers.",
    ),
  },
  summary: [
    'ConfigMaps hold settings, Secrets hold credentials; both reach pods as env vars (fixed at start) or mounted files (updated by an atomic ..data symlink swap, but not via subPath).',
    'Secrets are base64, not encrypted: enable encryption at rest, restrict RBAC, keep values out of Git and logs, prefer file mounts.',
    'startupProbe protects slow starts; livenessProbe restarts wedged processes (never check dependencies); readinessProbe controls traffic.',
    'CPU over the limit is throttled; memory over the limit is OOMKilled (exit 137). Pair memory limits with GOMEMLIMIT.',
    'QoS class follows from requests and limits: Guaranteed, Burstable or BestEffort, which decides eviction order under node pressure.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: ConfigMaps', url: 'https://kubernetes.io/docs/concepts/configuration/configmap/', kind: 'official' },
    { title: 'Kubernetes docs: Secrets', url: 'https://kubernetes.io/docs/concepts/configuration/secret/', kind: 'official' },
    { title: 'Good practices for Kubernetes Secrets', url: 'https://kubernetes.io/docs/concepts/security/secrets-good-practices/', kind: 'official' },
    { title: 'Resource Management for Pods and Containers', url: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/', kind: 'official' },
    { title: 'Pod Quality of Service Classes', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/', kind: 'official' },
    { title: 'Configure Liveness, Readiness and Startup Probes', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/', kind: 'official' },
  ],
  thinking: {
    model:
      'The pod spec is a contract between your process and the kubelet: here is my config, here is how to tell if I am alive, ready or still starting, and here is how much I need and may use. Most pod trouble is that contract saying something the program does not actually do.',
    questions: [
      'How does the program read config: env vars (fixed at start) or files (can change), and does it reload?',
      'What does each probe check, and could a dependency outage make the liveness probe restart healthy pods?',
      'How long can startup take in the worst case, and is a startup probe covering it?',
      'Is GOMEMLIMIT set below the memory limit, with room for non-heap memory?',
      'Who can read these Secrets, and are they encrypted at rest?',
    ],
    approach: [
      'Split config into non-secret settings (ConfigMap) and credentials (Secret, mounted as files).',
      "Write the three probes deliberately: startup for slow boots, liveness for 'the process is wedged', readiness for 'can serve now'.",
      'Keep liveness local to the process; let readiness reflect dependencies only if removing the pod from traffic helps.',
      'Set requests from measured usage, a memory limit with headroom, and GOMEMLIMIT around 80 to 90% of it.',
      'Enable encryption at rest, restrict Secret access with RBAC, and keep secret values out of Git and logs.',
    ],
    rulesOfThumb: [
      'Never check a database in a liveness probe.',
      'Env vars and subPath mounts never see ConfigMap updates; plain volume mounts do, after a delay.',
      'Memory over the limit is fatal (OOMKilled); CPU over the limit is throttled. Size memory more carefully.',
      'base64 is encoding, not encryption.',
    ],
    misconceptions: [
      {
        myth: 'Kubernetes Secrets are encrypted.',
        reality: 'By default they are base64-encoded in etcd; encryption at rest must be enabled and access restricted.',
      },
      {
        myth: 'A liveness probe should check everything the service depends on.',
        reality: 'Then a database outage restarts every pod, making recovery slower; liveness should only detect a wedged process.',
      },
    ],
    models: ['boundaries-and-contracts', 'what-if-it-fails', 'blast-radius'],
  },
}
