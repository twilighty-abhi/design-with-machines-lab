import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-k8s-deploying',
  moduleId: 'l7-m18-kubernetes',
  title: 'Deploying a Go service to Kubernetes',
  minutes: 16,
  objectives: [
    'Write the minimal manifests for a Go service: Deployment, Service, ConfigMap and Secret',
    'Explain how configuration reaches the process: environment variables, mounted files and the Downward API',
    'Set resource requests and limits that match the Go runtime settings from the previous module',
    'Apply a restrictive security context (non-root, read-only root filesystem, no capabilities)',
    'Load file-mounted secrets safely in Go',
  ],
  skills: ['production', 'cloud'],
  intro: md(
    "Kubernetes runs containers for you across a cluster of machines and keeps them running. You describe the **desired state** in YAML manifests (\"three replicas of this image, reachable on port 80\") and controllers continuously work to make reality match: they restart crashed containers, replace pods on failed nodes and roll out new versions.",
    "For a typical stateless Go HTTP service you need four objects: a **Deployment** (which image, how many replicas, how to update them), a **Service** (a stable virtual IP and DNS name in front of the pods), a **ConfigMap** (non-secret settings) and a **Secret** (credentials). This lesson writes them and shows how their values arrive in your Go process.",
  ),
  analogy: md(
    "A Deployment is a staffing agency contract: \"keep three cashiers on shift at all times, all trained on version 1.4.2\". The agency (controller) doesn't care which people turn up; if one goes home sick, it sends another. The Service is the shop's phone number: customers call one number and the call is routed to whichever cashier is free. ConfigMaps and Secrets are the instruction sheet and the safe combination handed to each cashier on arrival.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    caption: md(
      "A conceptual model of the control plane and nodes. `kubectl apply` stores your manifests in the API server; the Deployment controller creates a ReplicaSet, which creates Pods; the scheduler assigns each Pod to a node; and the kubelet on that node pulls the image and starts the container with the env vars and volumes from your manifest.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'services' } },
      caption: md("A Service selects pods by **label** and load-balances connections across the ready ones. Pods come and go with new IPs; the Service name (`orders-api`, or `orders-api.<namespace>.svc.cluster.local`) stays the same."),
    },
  ],
  internals: md(
    "### Labels tie it together",
    "The Deployment's `spec.selector.matchLabels` must match its pod template's labels, and the Service's `spec.selector` picks pods by those same labels. A typo here is the most common reason a Service has no endpoints.",
    "### How configuration reaches the process",
    "- **Environment variables**, from literal `env` values, a whole ConfigMap via `envFrom`, single keys via `valueFrom.configMapKeyRef`/`secretKeyRef`, or the **Downward API** (`fieldRef: metadata.name` for the pod name). Env vars are fixed when the container starts: editing the ConfigMap changes nothing until pods restart.\n- **Mounted files**, from a `configMap` or `secret` volume, one file per key. The kubelet updates mounted files when the object changes (eventually, after its sync period), by atomically swapping a symlink, unless you mounted with `subPath`. Your program only sees new values if it re-reads the file.",
    "Secrets are base64-encoded in the API, **not encrypted** by default. Protect them with RBAC, enable encryption at rest in the cluster, and prefer files over env vars for credentials: env vars are visible to anything that can read `/proc/<pid>/environ` in the container and tend to show up in crash dumps and debug output.",
    "### Requests and limits",
    "`requests` are what the scheduler reserves on a node; `limits` are enforced by the kernel via cgroups. A container over its memory limit is OOM-killed; over its CPU limit it is throttled. As covered in the previous module, Go 1.25+ reads the CPU **limit** for GOMAXPROCS, and you set `GOMEMLIMIT` to about 90% of the memory limit yourself.",
    "### Security context",
    "`runAsNonRoot: true` makes the kubelet refuse to start a container whose user is root (it must be able to tell, so use a numeric `USER` in the image). `readOnlyRootFilesystem: true` stops an attacker writing binaries; mount an `emptyDir` at `/tmp` if you need scratch space. `allowPrivilegeEscalation: false` and `capabilities: drop: [\"ALL\"]` remove privileges a Go web service never needs (binding to port 8080 needs none).",
  ),
  deepDive: md(
    "### The manifests",
    fence(`apiVersion: v1
kind: ConfigMap
metadata:
  name: orders-api
data:
  PORT: "8080"
  LOG_LEVEL: info
---
apiVersion: v1
kind: Secret
metadata:
  name: orders-api-db
type: Opaque
stringData:
  password: change-me   # in practice created by your secret tooling, not committed
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
  labels:
    app.kubernetes.io/name: orders-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: orders-api
  template:
    metadata:
      labels:
        app.kubernetes.io/name: orders-api
    spec:
      securityContext:
        runAsNonRoot: true
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: api
          image: registry.example.com/orders-api:1.4.2
          ports:
            - name: http
              containerPort: 8080
          envFrom:
            - configMapRef:
                name: orders-api
          env:
            - name: POD_NAME
              valueFrom:
                fieldRef:
                  fieldPath: metadata.name
            - name: DB_PASSWORD_FILE
              value: /etc/orders/secrets/password
            - name: GOMEMLIMIT
              value: 460MiB
          resources:
            requests:
              cpu: 500m
              memory: 512Mi
            limits:
              cpu: "2"
              memory: 512Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: db-secret
              mountPath: /etc/orders/secrets
              readOnly: true
      volumes:
        - name: db-secret
          secret:
            secretName: orders-api-db
---
apiVersion: v1
kind: Service
metadata:
  name: orders-api
spec:
  selector:
    app.kubernetes.io/name: orders-api
  ports:
    - name: http
      port: 80
      targetPort: http`, 'yaml'),
    "Probes and graceful termination are added in the next lesson.",
    "### Everyday commands",
    fence(`kubectl apply -f k8s/
kubectl rollout status deployment/orders-api
kubectl get pods -l app.kubernetes.io/name=orders-api
kubectl logs -l app.kubernetes.io/name=orders-api --tail=50
kubectl port-forward service/orders-api 8080:80
kubectl set image deployment/orders-api api=registry.example.com/orders-api:1.4.3
kubectl rollout undo deployment/orders-api`, 'sh'),
    "In practice the image tag is changed by your CD system (next module) rather than by hand, and manifests are templated per environment with Kustomize or Helm.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io/fs"
	"strings"
	"testing/fstest"
)

type Config struct {
	Port       string
	LogLevel   string
	PodName    string
	DBPassword string
}

// Load combines environment variables (from a ConfigMap and the Downward API)
// with a secret mounted as a file. Paths in fsys have no leading slash.
func Load(getenv func(string) string, fsys fs.FS) (Config, error) {
	cfg := Config{
		Port:     getenv("PORT"),
		LogLevel: getenv("LOG_LEVEL"),
		PodName:  getenv("POD_NAME"),
	}
	if cfg.Port == "" {
		cfg.Port = "8080"
	}
	path := strings.TrimPrefix(getenv("DB_PASSWORD_FILE"), "/")
	b, err := fs.ReadFile(fsys, path)
	if err != nil {
		return Config{}, fmt.Errorf("db password: %w", err)
	}
	cfg.DBPassword = strings.TrimSpace(string(b)) // files often end in "\\n"
	return cfg, nil
}

func main() {
	env := map[string]string{
		"PORT":             "8080",            // ConfigMap via envFrom
		"LOG_LEVEL":        "info",            // ConfigMap via envFrom
		"POD_NAME":         "orders-api-7d9f", // Downward API
		"DB_PASSWORD_FILE": "/etc/orders/secrets/password",
	}
	pod := fstest.MapFS{ // what the Secret volume looks like inside the pod
		"etc/orders/secrets/password": {Data: []byte("s3cr3t\\n")},
	}
	cfg, err := Load(func(k string) string { return env[k] }, pod)
	fmt.Printf("port=%s level=%s pod=%s password_len=%d err=%v\\n",
		cfg.Port, cfg.LogLevel, cfg.PodName, len(cfg.DBPassword), err)

	_, err = Load(func(k string) string { return env[k] }, fstest.MapFS{})
	fmt.Println(err)
}`,
    expectedOutput: `port=8080 level=info pod=orders-api-7d9f password_len=6 err=<nil>
db password: open etc/orders/secrets/password: file does not exist`,
  },
  walkthrough: [
    { lines: [10, 15], text: "One struct for everything the process needs. Each field's source is visible in the manifest: `PORT` and `LOG_LEVEL` from the ConfigMap, `POD_NAME` from the Downward API, the password from the Secret volume." },
    { lines: [17, 27], text: "`Load` takes `getenv` and an `fs.FS`. In `main` you'd pass `os.Getenv` and `os.DirFS(\"/\")`; in tests, a map and `fstest.MapFS`. `fs.FS` paths are slash-separated and unrooted, hence the `TrimPrefix`." },
    { lines: [28, 33], text: "The secret comes from a file named by an env var. Secret files frequently end with a newline (for example from `kubectl create secret generic --from-file`), so trim it, or authentication fails with a password that looks right." },
    { lines: [38, 49], text: "A model of what the kubelet provides. Note the log line prints the password's **length**, never the value." },
    { lines: [51, 52], text: "If the Secret isn't mounted (wrong `secretName`, missing key), startup fails with a clear error. The pod then shows `CrashLoopBackOff` and `kubectl logs` points straight at the cause." },
  ],
  mistakes: [
    {
      title: 'Selector and labels that don\'t match',
      wrong: `# Deployment template
labels:
  app: orders-api
---
# Service
selector:
  app.kubernetes.io/name: orders-api`,
      right: `# both
app.kubernetes.io/name: orders-api`,
      explanation: "The Service selects no pods, so it has no endpoints and connections fail. `kubectl get endpointslices -l kubernetes.io/service-name=orders-api` shows none. (For the Deployment itself, the API server rejects a selector that doesn't match the template's labels.)",
    },
    {
      title: 'Expecting env vars to follow ConfigMap edits',
      wrong: `kubectl edit configmap orders-api   # set LOG_LEVEL: debug
# ...and wait for the pods to pick it up`,
      right: `kubectl rollout restart deployment/orders-api
# or mount the ConfigMap as a file and re-read it`,
      explanation: "Environment variables are set when the container starts. Changing the ConfigMap has no effect on running pods' env. Restart the rollout, or mount it as a volume (without `subPath`) and have the Go code re-read it.",
    },
    {
      title: 'Putting credentials in the ConfigMap or the image',
      wrong: `kind: ConfigMap
data:
  DATABASE_URL: postgres://app:hunter2@db:5432/app`,
      right: `kind: Secret
stringData:
  password: ...
# mounted as a file, read via DB_PASSWORD_FILE`,
      explanation: "ConfigMaps are readable by anyone who can read config in the namespace and often end up in Git and in `kubectl describe` output. Use a Secret (with RBAC and encryption at rest) and keep the password out of URLs that get logged.",
    },
    {
      title: 'No resource requests or limits',
      explanation: "Without requests, the scheduler may pack pods onto a busy node, and the pod is first in line for eviction under pressure. Without a memory limit there's nothing to set `GOMEMLIMIT` against; without a CPU limit, GOMAXPROCS defaults to the node's CPU count. Always set requests; set limits deliberately and match the Go runtime settings to them.",
    },
  ],
  bestPractices: [
    "Use the recommended `app.kubernetes.io/name` label consistently in Deployment selectors, pod templates and Services.",
    "Read config from env into a typed struct at startup; read secrets from mounted files via a `*_FILE` env var.",
    "Set requests on every container, and align `GOMEMLIMIT` and CPU limits with the Go runtime.",
    "Run with `runAsNonRoot`, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false` and all capabilities dropped.",
    "Deploy immutable image tags (or digests), never `:latest`, so a rollout and a rollback are well defined.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You change `LOG_LEVEL` in a ConfigMap that the Deployment consumes with `envFrom`. When do running pods see the new value?',
      options: [
        'Within about a minute, when the kubelet syncs',
        'Only after the pods are restarted',
        'Immediately, because env vars are references',
        'Never; ConfigMaps are immutable',
      ],
      answer: 1,
      explanation: "Environment variables are copied into the container at start. Only volume-mounted ConfigMaps (without `subPath`) are updated in place.",
    },
    {
      kind: 'findbug',
      prompt: 'The pods are Running, but `curl orders-api` (port 80) from another pod gets "connection refused". Click the line responsible.',
      code: `apiVersion: v1
kind: Service
metadata:
  name: orders-api
spec:
  selector:
    app.kubernetes.io/name: orders-api
  ports:
    - name: http
      port: 80
      targetPort: 80`,
      bugLines: [11],
      explanation: "The Service forwards to port 80 on the pods, but the Go server listens on 8080. Use `targetPort: 8080`, or better `targetPort: http` to refer to the container port by name.",
    },
    {
      kind: 'mcq',
      prompt: 'Why read a database password from a mounted file rather than an environment variable?',
      options: [
        'Files are encrypted by the kubelet, env vars are not',
        'Env vars leak more easily (child processes, /proc, crash and debug dumps), and mounted files can be rotated without a restart',
        'Go cannot read env vars longer than 64 bytes',
        'Kubernetes forbids secretKeyRef',
      ],
      answer: 1,
      explanation: "Both come from the same Secret, and neither is magically encrypted. Files are less likely to leak by accident and are updated in place when the Secret changes, so a program that re-reads them can pick up a rotated credential.",
    },
    {
      kind: 'predict',
      prompt: 'A secret file was created from a text editor that added a trailing newline. What does this print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	file := "hunter2\\n"
	fmt.Println(file == "hunter2", len(file))
	fmt.Println(strings.TrimSpace(file) == "hunter2")
}`,
      answer: `false 8
true`,
      explanation: "The raw content includes the newline, so a direct comparison fails (8 bytes, not 7). `strings.TrimSpace` removes it.",
    },
  ],
  exercises: [
    {
      id: 'l7-k8s-deploying-ex1',
      title: 'Load a mounted Secret',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A Secret mounted as a volume becomes a directory with one file per key. Implement `loadSecrets(fsys, dir, keys...)`:",
        "- Read `path.Join(dir, key)` for each key and trim surrounding whitespace.\n- If a file is missing, return an error that names the key and wraps the underlying error (so `errors.Is(err, fs.ErrNotExist)` works).\n- If a value is empty after trimming, return an error that names the key and contains the word `empty`.\n- Never put a secret value into an error message.",
      ),
      starter: `package main

import (
	"fmt"
	"io/fs"
	"path"
	"testing/fstest"
)

// loadSecrets reads each named key from a mounted Secret directory.
// Each value is trimmed of surrounding whitespace. A missing or empty key
// is an error that names the key (but never includes any secret value).
func loadSecrets(fsys fs.FS, dir string, keys ...string) (map[string]string, error) {
	out := make(map[string]string, len(keys))
	for _, k := range keys {
		// TODO: read path.Join(dir, k) from fsys, trim it, and reject
		// missing or empty values with an error that names k.
		_ = path.Join(dir, k)
	}
	return out, nil
}

func main() {
	mount := fstest.MapFS{
		"etc/secrets/db-password": {Data: []byte("pa55word\\n")},
		"etc/secrets/api-key":     {Data: []byte("  key-123  ")},
	}
	s, err := loadSecrets(mount, "etc/secrets", "db-password", "api-key")
	fmt.Println(len(s["db-password"]), len(s["api-key"]), err)
	_, err = loadSecrets(mount, "etc/secrets", "db-password", "jwt-key")
	fmt.Println(err)
}`,
      solution: `package main

import (
	"fmt"
	"io/fs"
	"path"
	"strings"
	"testing/fstest"
)

// loadSecrets reads each named key from a mounted Secret directory.
// Each value is trimmed of surrounding whitespace. A missing or empty key
// is an error that names the key (but never includes any secret value).
func loadSecrets(fsys fs.FS, dir string, keys ...string) (map[string]string, error) {
	out := make(map[string]string, len(keys))
	for _, k := range keys {
		b, err := fs.ReadFile(fsys, path.Join(dir, k))
		if err != nil {
			return nil, fmt.Errorf("secret %q: %w", k, err)
		}
		v := strings.TrimSpace(string(b))
		if v == "" {
			return nil, fmt.Errorf("secret %q is empty", k)
		}
		out[k] = v
	}
	return out, nil
}

func main() {
	mount := fstest.MapFS{
		"etc/secrets/db-password": {Data: []byte("pa55word\\n")},
		"etc/secrets/api-key":     {Data: []byte("  key-123  ")},
	}
	s, err := loadSecrets(mount, "etc/secrets", "db-password", "api-key")
	fmt.Println(len(s["db-password"]), len(s["api-key"]), err)
	_, err = loadSecrets(mount, "etc/secrets", "db-password", "jwt-key")
	fmt.Println(err)
}`,
      hints: [
        "`fs.ReadFile(fsys, path.Join(dir, k))` reads one key. Use `path`, not `path/filepath`: `fs.FS` paths are always slash-separated.",
        "Wrap with `fmt.Errorf(\"secret %q: %w\", k, err)` to keep `errors.Is` working.",
        "`strings.TrimSpace` removes the trailing `\\n` (and `\\r\\n`) that secret files often have.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"io/fs"
	"strings"
	"testing"
	"testing/fstest"
)

var mount = fstest.MapFS{
	"run/secrets/db-password": {Data: []byte("pa55word\\n")},
	"run/secrets/api-key":     {Data: []byte("\\t key-123 \\r\\n")},
	"run/secrets/empty":       {Data: []byte("\\n")},
}

func TestLoadsAndTrims(t *testing.T) {
	got, err := loadSecrets(mount, "run/secrets", "db-password", "api-key")
	if err != nil {
		t.Fatal(err)
	}
	if got["db-password"] != "pa55word" || got["api-key"] != "key-123" || len(got) != 2 {
		t.Fatalf("got %q", got)
	}
}

func TestMissing(t *testing.T) {
	_, err := loadSecrets(mount, "run/secrets", "db-password", "jwt-key")
	if err == nil {
		t.Fatal("want an error for a missing key")
	}
	if !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("error %v should wrap fs.ErrNotExist", err)
	}
	if !strings.Contains(err.Error(), "jwt-key") {
		t.Errorf("error %q should name the missing key", err)
	}
	if strings.Contains(err.Error(), "pa55word") {
		t.Errorf("error %q leaks a secret value", err)
	}
}

func TestEmpty(t *testing.T) {
	_, err := loadSecrets(mount, "run/secrets", "empty")
	if err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("got %v, want an error naming the empty key", err)
	}
}` },
      expectedOutputDescription: '`TestLoadsAndTrims`, `TestMissing` and `TestEmpty` pass.',
    },
  ],
  summary: [
    'A Deployment keeps N replicas of a pod template running; a Service gives them a stable name and load-balances across ready pods.',
    'Labels connect Deployments, pods and Services; a mismatch leaves a Service with no endpoints.',
    'Env vars (ConfigMap, Secret refs, Downward API) are fixed at container start; mounted files update in place.',
    'Prefer file-mounted secrets, trim their contents, and never log their values.',
    'Set requests and limits, align GOMEMLIMIT and GOMAXPROCS with them, and run with a restrictive security context.',
  ],
  furtherReading: [
    { title: 'Kubernetes: Deployments', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', kind: 'official' },
    { title: 'Kubernetes: Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/', kind: 'official' },
    { title: 'Kubernetes: ConfigMaps', url: 'https://kubernetes.io/docs/concepts/configuration/configmap/', kind: 'official' },
    { title: 'Kubernetes: Secrets', url: 'https://kubernetes.io/docs/concepts/configuration/secret/', kind: 'official' },
    { title: 'Kubernetes: Configure a security context for a pod or container', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/security-context/', kind: 'official' },
  ],
  glossary: ['gomemlimit', 'gomaxprocs', 'sd-deployment', 'sd-pod', 'sd-configmap', 'sd-k8s-secret', 'sd-resource-requests-limits', 'sd-qos-class'],
  thinking: {
    model:
      'Kubernetes is a thermostat, not a script: you write down the state you want and controllers keep nudging reality toward it. Labels are the wiring between the pieces, so most "it deployed but nothing works" problems are a label that does not match.',
    questions: [
      'Do the Deployment\'s selector, the pod template\'s labels and the Service\'s selector all match?',
      'How does each config value reach the process: an env var (fixed at start) or a mounted file (updated in place)?',
      'Which values are secret, and do they live only in Secrets, never in the ConfigMap or the image?',
      'Do requests and limits match the Go runtime settings (`GOMEMLIMIT`, `GOMAXPROCS`)?',
      'What could this container do if compromised: which user, which filesystem, which capabilities?',
    ],
    approach: [
      'Write the Deployment with a pinned image, replicas, labels, requests and limits, and a security context.',
      'Add a Service whose selector matches the pod labels, and check that it has endpoints.',
      'Put non-secret settings in a ConfigMap and credentials in a Secret, mounted as files where possible.',
      'Derive `GOMEMLIMIT` from the memory limit, for example through the Downward API.',
      'Apply, then verify with `kubectl rollout status`, `kubectl get endpoints` and the pod logs.',
    ],
    rulesOfThumb: [
      'If a Service has no endpoints, compare labels before anything else.',
      'Editing a ConfigMap does not change env vars in running pods; restart the rollout or use mounted files.',
      'Always set requests and a memory limit; without requests the scheduler is guessing.',
      'Start every container non-root, read-only, with all capabilities dropped, and add back only what demonstrably fails.',
    ],
    misconceptions: [
      {
        myth: 'Kubernetes Secrets are encrypted, so they are safe anywhere.',
        reality: 'By default they are base64-encoded and protected by access control; encryption at rest is a cluster setting. Treat read access to Secrets as access to the credentials.',
      },
      {
        myth: '`kubectl apply` performs the deploy.',
        reality: 'It records the desired state; controllers do the work afterwards. Success means "accepted", not "running", so check the rollout status.',
      },
    ],
    models: ['where-is-the-state', 'boundaries-and-contracts'],
  },
}
