import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Manifests maps an object name (Deployment/hello) to its spec.
type Manifests map[string]string

// repo is the Git history: each commit is a full snapshot of the manifests.
type repo struct {
	revs  []string
	trees map[string]Manifests
}

func (r *repo) commit(rev string, m Manifests) {
	r.revs = append(r.revs, rev)
	r.trees[rev] = m
}

func (r *repo) head() (string, Manifests) {
	rev := r.revs[len(r.revs)-1]
	return rev, r.trees[rev]
}

// reconcile is one pass of the in-cluster agent: read Git, diff against the
// live cluster, apply differences and prune what Git no longer contains.
func reconcile(r *repo, live Manifests) {
	rev, desired := r.head()
	var ops []string
	for _, name := range slices.Sorted(maps.Keys(desired)) {
		if live[name] != desired[name] {
			live[name] = desired[name]
			ops = append(ops, "apply "+name)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(live)) {
		if _, ok := desired[name]; !ok {
			delete(live, name)
			ops = append(ops, "prune "+name)
		}
	}
	if len(ops) == 0 {
		fmt.Printf("  sync @%s: Synced, nothing to do\\n", rev)
		return
	}
	fmt.Printf("  sync @%s: %s\\n", rev, strings.Join(ops, ", "))
}

func main() {
	r := &repo{trees: map[string]Manifests{}}
	live := Manifests{}

	fmt.Println("1. commit a1: first version")
	r.commit("a1", Manifests{
		"Deployment/hello": "image=hello:1.0 replicas=3",
		"Service/hello":    "port=80",
		"ConfigMap/flags":  "beta=false",
	})
	reconcile(r, live)

	fmt.Println("2. someone runs kubectl scale --replicas=1")
	live["Deployment/hello"] = "image=hello:1.0 replicas=1"
	reconcile(r, live)

	fmt.Println("3. commit b2: new image, flags ConfigMap removed")
	r.commit("b2", Manifests{
		"Deployment/hello": "image=hello:1.1 replicas=3",
		"Service/hello":    "port=80",
	})
	reconcile(r, live)

	fmt.Println("4. hello:1.1 is bad: git revert b2 -> commit c3")
	r.commit("c3", r.trees["a1"])
	reconcile(r, live)
	reconcile(r, live)
}
`

const decideStarter = `package main

import (
	"fmt"
)

// Object is a live object in the cluster. Managed is true when the GitOps
// agent created it (it carries the agent's tracking label).
type Object struct {
	Spec    string
	Managed bool
}

type Policy struct {
	Prune    bool // delete managed objects that are no longer in Git
	SelfHeal bool // also revert live changes when Git has not changed
}

// Decide returns the operations one automated sync pass performs.
//   - "apply NAME" for every desired object that is missing or differs live;
//   - "delete NAME" for every Managed live object not in desired, only if
//     p.Prune; unmanaged objects are never deleted;
//   - if head == lastSynced (no new commit) and !p.SelfHeal, do nothing:
//     drift is reported but left alone.
//
// Applies come first, then deletes, each sorted by name.
func Decide(lastSynced, head string, desired map[string]string, live map[string]Object, p Policy) []string {
	// TODO
	return nil
}

func main() {
	desired := map[string]string{"Deployment/hello": "replicas=3"}
	live := map[string]Object{"Deployment/hello": {"replicas=1", true}}
	fmt.Println(Decide("a1", "a1", desired, live, Policy{}))
	fmt.Println(Decide("a1", "a1", desired, live, Policy{SelfHeal: true}))
}
`

const decideSolution = `package main

import (
	"fmt"
	"maps"
	"slices"
)

// Object is a live object in the cluster. Managed is true when the GitOps
// agent created it (it carries the agent's tracking label).
type Object struct {
	Spec    string
	Managed bool
}

type Policy struct {
	Prune    bool // delete managed objects that are no longer in Git
	SelfHeal bool // also revert live changes when Git has not changed
}

// Decide returns the operations one automated sync pass performs.
//   - "apply NAME" for every desired object that is missing or differs live;
//   - "delete NAME" for every Managed live object not in desired, only if
//     p.Prune; unmanaged objects are never deleted;
//   - if head == lastSynced (no new commit) and !p.SelfHeal, do nothing:
//     drift is reported but left alone.
//
// Applies come first, then deletes, each sorted by name.
func Decide(lastSynced, head string, desired map[string]string, live map[string]Object, p Policy) []string {
	if head == lastSynced && !p.SelfHeal {
		return nil
	}
	var ops []string
	for _, name := range slices.Sorted(maps.Keys(desired)) {
		if obj, ok := live[name]; !ok || obj.Spec != desired[name] {
			ops = append(ops, "apply "+name)
		}
	}
	if p.Prune {
		for _, name := range slices.Sorted(maps.Keys(live)) {
			if _, ok := desired[name]; !ok && live[name].Managed {
				ops = append(ops, "delete "+name)
			}
		}
	}
	return ops
}

func main() {
	desired := map[string]string{"Deployment/hello": "replicas=3"}
	live := map[string]Object{"Deployment/hello": {"replicas=1", true}}
	fmt.Println(Decide("a1", "a1", desired, live, Policy{}))
	fmt.Println(Decide("a1", "a1", desired, live, Policy{SelfHeal: true}))
}
`

const decideTest = `package main

import (
	"slices"
	"testing"
)

var desired = map[string]string{
	"ConfigMap/app":    "level=info",
	"Deployment/hello": "image=hello:1.1",
	"Service/hello":    "port=80",
}

func live() map[string]Object {
	return map[string]Object{
		"Deployment/hello": {"image=hello:1.0", true}, // differs
		"Service/hello":    {"port=80", true},         // in sync
		"ConfigMap/old":    {"x=1", true},             // removed from Git
		"Secret/manual":    {"token", false},          // created by hand
	}
}

func TestNewCommit(t *testing.T) {
	got := Decide("a1", "b2", desired, live(), Policy{})
	want := []string{"apply ConfigMap/app", "apply Deployment/hello"}
	if !slices.Equal(got, want) {
		t.Fatalf("no prune: got %q, want %q", got, want)
	}
	got = Decide("a1", "b2", desired, live(), Policy{Prune: true})
	want = []string{"apply ConfigMap/app", "apply Deployment/hello", "delete ConfigMap/old"}
	if !slices.Equal(got, want) {
		t.Fatalf("prune: got %q, want %q (unmanaged Secret/manual must survive)", got, want)
	}
}

func TestDriftWithoutNewCommit(t *testing.T) {
	if got := Decide("b2", "b2", desired, live(), Policy{Prune: true}); len(got) != 0 {
		t.Fatalf("selfHeal off, same revision: got %q, want no operations", got)
	}
	got := Decide("b2", "b2", desired, live(), Policy{Prune: true, SelfHeal: true})
	want := []string{"apply ConfigMap/app", "apply Deployment/hello", "delete ConfigMap/old"}
	if !slices.Equal(got, want) {
		t.Fatalf("selfHeal on: got %q, want %q", got, want)
	}
}

func TestInSync(t *testing.T) {
	l := map[string]Object{}
	for k, v := range desired {
		l[k] = Object{v, true}
	}
	l["Secret/manual"] = Object{"token", false}
	if got := Decide("a1", "b2", desired, l, Policy{Prune: true, SelfHeal: true}); len(got) != 0 {
		t.Fatalf("in sync: got %q, want no operations", got)
	}
}
`

const argoApp = `apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: hello
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://git.example.com/platform/hello-deploy.git
    targetRevision: main
    path: overlays/production
  destination:
    server: https://kubernetes.default.svc
    namespace: hello
  syncPolicy:
    automated:
      prune: true     # delete objects removed from Git
      selfHeal: true  # revert changes made directly in the cluster`

const fluxSync = `apiVersion: source.toolkit.fluxcd.io/v1
kind: GitRepository
metadata:
  name: hello-deploy
  namespace: flux-system
spec:
  interval: 1m
  url: https://git.example.com/platform/hello-deploy
  ref:
    branch: main
---
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata:
  name: hello
  namespace: flux-system
spec:
  interval: 10m
  sourceRef:
    kind: GitRepository
    name: hello-deploy
  path: ./overlays/production
  prune: true
  targetNamespace: hello`

export const lesson: Lesson = {
  id: 'b6-iac-gitops',
  moduleId: 'b6-m6-iac',
  title: 'GitOps and immutable infrastructure',
  minutes: 12,
  glossary: ['sd-gitops', 'sd-immutable-infrastructure', 'sd-drift', 'sd-reconciliation-loop', 'sd-iac'],
  objectives: [
    'Explain GitOps: Git as the source of truth, pulled and continuously reconciled by an in-cluster agent',
    'Describe sync, prune and self-heal, and how rollback becomes a git revert',
    'Contrast immutable infrastructure (replace) with mutable infrastructure (patch in place)',
    'Decide when push-based CI/CD or pull-based GitOps fits better',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "Infrastructure as code (previous lesson) puts desired state in Git, but something still has to run `apply`, usually a person or a CI job, and between runs the real system can drift. **GitOps** closes that gap: an agent running **inside** the cluster watches a Git repository and continuously makes the cluster match it. Nobody runs `kubectl apply` against production; changes are pull requests.",
    "The OpenGitOps project summarizes it as four principles: the system is described **declaratively**; the desired state is **versioned and immutable** (Git history); agents **pull** the desired state automatically; and they **continuously reconcile** actual state towards it. Argo CD and Flux are the common implementations for Kubernetes.",
    "GitOps pairs naturally with **immutable infrastructure**: instead of changing running servers or containers in place, you build a new version and replace the old one. Each change is then a new, reviewed, reproducible artifact, and \"what is running\" always equals \"what is in Git\".",
  ),
  analogy: md(
    "Think of a thermostat with the setpoint written on a sheet that only the building manager can change through a signed request. The thermostat (the agent) keeps checking the room and heats or cools until it matches the sheet. If someone opens a window (a manual `kubectl edit`), the thermostat notices and corrects. To change the temperature you do not fiddle with the radiator: you file a request to change the sheet, and the history of requests tells you who changed what and when.",
    "Immutable infrastructure is replacing a light bulb instead of repairing its filament in place: the replacement is a known-good unit from the box, every time.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    caption: md(
      "Simulation (model). GitOps reuses the core Kubernetes idea: controllers compare desired and actual state and act on the difference. Apply a Deployment and watch each component do one small job; delete a Pod and the ReplicaSet controller recreates it. A GitOps agent is one more controller in this picture, whose desired state comes from Git instead of from someone's `kubectl apply`.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'iac' } },
      caption: md(
        "Simulation (model). Drift in a plan/apply tool: toggle versioning in the \"console\" and the next plan reports \"Objects have changed outside of Terraform\". In plan/apply IaC, drift is found only when someone runs a plan; a GitOps agent with self-heal finds and reverts it on its next reconcile.",
      ),
    },
  ],
  internals: md(
    "### How a GitOps agent works",
    "1. **Fetch**: poll the repository (or receive a webhook) and resolve the target revision (a branch, tag or commit) to a commit SHA.\n2. **Render**: turn the files at that commit into plain Kubernetes manifests (raw YAML, Kustomize overlays, Helm charts).\n3. **Diff**: compare each rendered object with the live object from the API server. The agent tracks which live objects it owns with a label or annotation, so it never touches objects it did not create.\n4. **Sync**: apply objects that are missing or different. With **prune** enabled, delete owned objects that no longer exist in Git (Argo CD and Flux both make pruning an explicit option, because deleting is dangerous).\n5. **Report** status: Synced / OutOfSync, plus health (are the Deployments actually available?).",
    "**Self-heal** decides what happens when the cluster changes but Git does not. In Argo CD, automated sync by default runs once per new commit; a manual `kubectl scale` is shown as OutOfSync but left alone. With `selfHeal: true` it is reverted on the next pass. Flux's Kustomization re-applies on every `interval`, which corrects drift by default.",
    "### What changes in the delivery pipeline",
    "CI still tests and builds the image. Instead of deploying, its last step updates the **config repository** (often a separate repo) with the new image digest, through a commit or a pull request. The agent picks it up. Promotion to production is a pull request that changes the production overlay; **rollback is `git revert`**, which the agent applies like any other change. The audit log is the Git history.",
    "### Immutable infrastructure",
    "**Mutable**: servers live for years and are patched in place (SSH, configuration management runs). Over time each one diverges a little: snowflake servers that nobody can rebuild. **Immutable**: never modify a running instance; build a new image (container image, VM image) with the change and replace instances through a rollout. Containers on Kubernetes are immutable by construction (a new image means new Pods). Benefits: every running instance matches a tested artifact, rollbacks redeploy the previous artifact, and instances are disposable. Costs: every change, even a one-line config fix, needs a build and rollout, so fast pipelines are a prerequisite; and state must live outside the instances (databases, object storage, volumes).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Push CI, pull CD',
        design: {
          nodes: [
            { id: 'dev', kind: 'client', label: 'Developer', x: 90, y: 160 },
            { id: 'ci', kind: 'worker', label: 'CI (test, build)', x: 300, y: 160 },
            { id: 'reg', kind: 'object-storage', label: 'Image registry', x: 520, y: 80 },
            { id: 'git', kind: 'external-api', label: 'Config repo (Git)', x: 520, y: 280, config: { 'overlays/production': 'image: hello@sha256:…' } },
            { id: 'agent', kind: 'worker', label: 'Argo CD / Flux (in cluster)', x: 780, y: 280, config: { syncPolicy: 'automated, prune, selfHeal' } },
            { id: 'api', kind: 'kube-apiserver', label: 'Kubernetes API server', x: 780, y: 480, replicas: 3 },
            { id: 'app', kind: 'go-service', label: 'hello (Pods)', x: 320, y: 480, replicas: 3 },
          ],
          edges: [
            { id: 'e1', from: 'dev', to: 'ci', protocol: 'https', label: 'push / PR' },
            { id: 'e2', from: 'ci', to: 'reg', protocol: 'https', label: 'push image' },
            { id: 'e3', from: 'ci', to: 'git', protocol: 'https', label: 'commit new digest' },
            { id: 'e4', from: 'agent', to: 'git', protocol: 'https', label: 'poll / webhook' },
            { id: 'e5', from: 'agent', to: 'api', protocol: 'https', label: 'apply manifests' },
            { id: 'e7', from: 'app', to: 'api', protocol: 'https', label: 'kubelet watches Pod specs' },
            { id: 'e6', from: 'app', to: 'reg', protocol: 'https', label: 'pull image' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'A release through GitOps',
              steps: [
                { edge: 'e1', note: 'The application change is merged.' },
                { edge: 'e2', note: 'CI builds and pushes the image once.' },
                { edge: 'e3', note: 'CI (or a bot PR) writes the new digest into the config repo. CI has no cluster credentials.' },
                { edge: 'e4', note: 'The agent inside the cluster sees a new commit and diffs it against the live objects.' },
                { edge: 'e5', note: 'It applies the change through the API server; the Deployment controller creates new Pods.' },
                { edge: 'e7', reverse: true, note: 'The kubelet on each node watches the API server for its Pods and starts the new containers.' },
                { edge: 'e6', note: 'Each node pulls the image by digest.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The arrows into the cluster all start inside it: the agent pulls from Git, Pods pull from the registry. Production credentials never leave the cluster, and the config repo is the single place that says what runs where.",
    ),
  },
  tradeoffs: md(
    "### Push (CI deploys) vs pull (GitOps)",
    "- **Push-based CD** (the pipeline runs `kubectl` or `helm upgrade`): simplest to set up, one tool, deploy steps can run tests and waits in sequence. Costs: CI holds production credentials; drift between deploys goes unnoticed; the cluster state is whatever the last job did.\n- **Pull-based GitOps**: no cluster credentials outside the cluster, continuous drift correction, Git history as audit log, easy multi-cluster fan-out. Costs: another system to run and secure (the agent has wide permissions in the cluster); ordering and post-deploy checks need agent features (sync waves, hooks, or a progressive-delivery controller); secrets need a dedicated approach, since plain Secrets must not be committed to Git (use an external secrets operator or encrypted secrets).",
    "### Self-heal on or off",
    "Self-heal enforces Git as the only way to change things, which is the point, but it also reverts an engineer's emergency `kubectl` fix during an incident. Teams usually enable it, and provide a documented way to pause sync for an application during incidents.",
    "### Immutable vs mutable",
    "Immutable replacement fits stateless services, containers and anything you can rebuild from an image. Mutable, in-place change still fits large stateful systems that cannot be recreated quickly (a database server with terabytes of data): patch them carefully and keep their configuration in code.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `1. commit a1: first version
  sync @a1: apply ConfigMap/flags, apply Deployment/hello, apply Service/hello
2. someone runs kubectl scale --replicas=1
  sync @a1: apply Deployment/hello
3. commit b2: new image, flags ConfigMap removed
  sync @b2: apply Deployment/hello, prune ConfigMap/flags
4. hello:1.1 is bad: git revert b2 -> commit c3
  sync @c3: apply ConfigMap/flags, apply Deployment/hello
  sync @c3: Synced, nothing to do`,
  },
  walkthrough: [
    { lines: [10, 27], text: "Git as a list of commits, each a full snapshot of the manifests. `head` returns the newest commit: the desired state." },
    { lines: [29, 39], text: "One reconcile pass: every desired object that is missing or different in the cluster is applied. Iterating over sorted names keeps the output deterministic." },
    { lines: [40, 45], text: "Pruning: anything live that Git no longer contains is deleted. Here the agent owns every object in `live`; a real agent only prunes objects carrying its tracking label." },
    { lines: [46, 50], text: "Report: either the list of operations or \"Synced\". Running the same pass again with no changes does nothing, which is what makes a continuous loop safe." },
    { lines: [57, 63], text: "The first commit is applied in full." },
    { lines: [65, 67], text: "A manual `kubectl scale` changes the live Deployment. The next pass sees a difference from Git and reverts it: this model always self-heals." },
    { lines: [69, 74], text: "A new commit changes the image and removes the ConfigMap: the agent applies the Deployment and prunes the ConfigMap." },
    { lines: [76, 79], text: "Rollback is a new commit whose content is the old snapshot (what `git revert` produces). The agent restores both objects; a second pass finds nothing to do. History keeps all three commits." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    instructions: md(
      "**In the simulation:** converge a Deployment, then delete a Pod and fail a node. Each time, a controller notices the difference between desired and actual state and acts. GitOps adds one more layer of the same loop on top: Git → Deployment objects.",
      "**In the Go example (real execution):**",
      "1. Comment out the prune loop (lines 40–45) and run. In step 3 `ConfigMap/flags` is no longer pruned and lives on in the cluster even though Git no longer has it; after the revert in step 4 only the Deployment changes. Without pruning, deleted config accumulates as orphans that still affect the running system.\n2. Restore it, and in step 2 change the scaled object to a name Git does not know, `live[\"Deployment/debug\"] = \"image=busybox\"`. The next pass prunes it: everything the agent owns but Git does not describe is removed. That is why real agents only prune objects carrying their tracking label, and why prune is opt-in.",
      "Why: the loop's power and its danger are the same property. It makes the cluster equal to Git, whatever caused the difference, so what the agent owns and what Git contains must be exactly what you intend.",
    ),
  },
  production: md(
    "### Argo CD Application",
    fence(argoApp, 'yaml'),
    "### Flux GitRepository and Kustomization",
    fence(fluxSync, 'yaml'),
    "- Keep application source and deployment config in separate repositories (or at least separate directories with separate owners), so CI's commits to config do not retrigger application builds.\n- Use one overlay per environment (Kustomize) or values file (Helm); promotion is a PR that copies a digest from the staging overlay to the production overlay.\n- Never commit plain Secrets: reference an external secret store or commit encrypted secrets that only the cluster can decrypt.\n- Do not manage fields that something else owns: leave `replicas` out of Git when a HorizontalPodAutoscaler controls it, or the agent and the autoscaler will fight.\n- Alert on OutOfSync and Degraded applications, and give on-call a documented way to suspend sync during incidents.",
  ),
  mistakes: [
    {
      title: 'GitOps agent and autoscaler fighting over replicas',
      wrong: `# deployment.yaml in Git, while an HPA scales hello between 3 and 20
spec:
  replicas: 3`,
      right: `# replicas omitted: the HPA owns it
spec:
  selector:
    matchLabels:
      app: hello`,
      explanation: "With self-heal, every time the HPA scales up the agent sees a difference from Git and scales back to 3, and the cycle repeats under load. Leave fields owned by another controller out of Git (or configure the agent to ignore them).",
    },
    {
      title: 'Hot-fixing production with kubectl',
      explanation: "A manual `kubectl set image` during an incident is either reverted by self-heal minutes later, or (without self-heal) silently overwritten by the next commit. Fix forward or roll back through Git (a revert merges in seconds), or suspend sync explicitly and record why.",
    },
    {
      title: 'Turning on prune without ownership tracking in mind',
      explanation: "Prune deletes everything the agent tracks that Git no longer describes. Moving manifests between applications, renaming a directory, or pointing an application at the wrong path can delete live objects, including PersistentVolumeClaims. Review diffs of the config repo like code, and protect critical objects (Argo CD supports a `Prune=false` sync option per resource).",
    },
    {
      title: 'Mutating running containers',
      wrong: `kubectl exec deploy/hello -- sh -c 'apk add curl && edit /etc/app.conf'`,
      right: `# change the Dockerfile or the ConfigMap in Git, build, and roll out`,
      explanation: "Changes inside a running container are lost when the Pod restarts and exist on only one replica in the meantime. They also make the running system differ from every artifact you can inspect. Treat containers as immutable: change the image or the config in Git and replace them.",
    },
  ],
  bestPractices: [
    "Make Git the only way to change cluster state: CI writes digests to a config repo; an in-cluster agent applies it.",
    "Enable automated sync with self-heal for drift correction, and enable prune deliberately with clear ownership of objects.",
    "Roll back with git revert; promote between environments with pull requests on overlays.",
    "Keep secrets out of Git in plain text; leave controller-owned fields (replicas under an HPA) out of manifests.",
    "Treat instances and containers as immutable: build a new artifact and replace, never patch in place.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "In GitOps, how do changes reach the production cluster?",
      options: [
        'CI runs kubectl apply with production credentials',
        'An agent inside the cluster pulls the desired state from Git and reconciles the cluster towards it',
        'Engineers apply manifests from their laptops after review',
        'The container registry pushes new images to the nodes',
      ],
      answer: 1,
      explanation: "GitOps is pull-based: the agent (Argo CD, Flux) runs in the cluster, watches Git and applies differences continuously. CI never needs production cluster credentials.",
    },
    {
      kind: 'mcq',
      prompt: "Argo CD automated sync is on with `selfHeal: false`. Someone runs `kubectl scale deployment/hello --replicas=1`, and nothing is committed. What happens?",
      options: [
        'The change is reverted within seconds',
        'The application shows OutOfSync, but the change stays until the next sync is triggered (e.g. a new commit)',
        'Argo CD deletes the Deployment',
        'kubectl refuses the change',
      ],
      answer: 1,
      explanation: "By default, live-cluster changes do not trigger an automated sync; Argo CD reports the drift. With `selfHeal: true` it would re-sync and restore 3 replicas.",
    },
    {
      kind: 'predict',
      prompt: "A minimal reconcile loop with pruning. What does it print?",
      code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

func main() {
	git := map[string]string{"Deployment/web": "v2", "Service/web": "80"}
	live := map[string]string{"Deployment/web": "v1", "Service/web": "80", "ConfigMap/old": "x"}
	for _, k := range slices.Sorted(maps.Keys(git)) {
		if live[k] != git[k] {
			fmt.Println("apply", k)
		}
	}
	for _, k := range slices.Sorted(maps.Keys(live)) {
		if _, ok := git[k]; !ok {
			fmt.Println("prune", k)
		}
	}
}`,
      answer: `apply Deployment/web
prune ConfigMap/old`,
      explanation: "The Service matches Git, so nothing happens to it. The Deployment differs and is applied; the ConfigMap is in the cluster but not in Git and is pruned.",
    },
    {
      kind: 'mcq',
      prompt: "Which statement best describes immutable infrastructure?",
      options: [
        'Infrastructure that can never be changed',
        'Running instances are never modified; changes ship as a new image that replaces them',
        'Configuration is stored in read-only files on each server',
        'All servers run the same operating system version',
      ],
      answer: 1,
      explanation: "Immutable infrastructure still changes constantly, just never in place: you build a new artifact and replace instances. That keeps every instance identical to a tested artifact and makes rollback a redeploy of the previous one.",
    },
  ],
  exercises: [
    {
      id: 'b6-gitops-ex1',
      title: 'Decide one automated sync pass',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Decide(lastSynced, head, desired, live, policy)`, the decision an Argo-CD-like agent makes on each pass:",
        "- if `head == lastSynced` (no new commit) and `policy.SelfHeal` is false, return no operations: the drift is reported but left alone;\n- otherwise return `\"apply NAME\"` for each desired object that is missing live or whose `Spec` differs;\n- and, only when `policy.Prune` is true, `\"delete NAME\"` for each live object that is `Managed` and not in `desired` (unmanaged objects are never deleted);\n- applies first, then deletes, each group sorted by name.",
      ),
      starter: decideStarter,
      solution: decideSolution,
      hints: [
        "Handle the \"no new commit and no self-heal\" case first and return `nil`.",
        "Iterate `slices.Sorted(maps.Keys(desired))` for applies, then `slices.Sorted(maps.Keys(live))` for deletes.",
        "Use the comma-ok form: `obj, ok := live[name]`.",
      ],
      check: { type: 'test', testCode: decideTest },
      expectedOutputDescription: "`go test` passes `TestNewCommit`, `TestDriftWithoutNewCommit` and `TestInSync`.",
    },
  ],
  realWorld: md(
    "- **Principles**: the OpenGitOps project (a CNCF sandbox project) publishes the four GitOps principles quoted above.\n- **Argo CD**: the automated sync documentation describes `prune` and `selfHeal`, both off by default, and that automated sync runs once per unique commit and parameter combination unless self-heal is on.\n- **Flux**: the Kustomization docs describe `interval`, `prune` and garbage collection of objects removed from the source, and the GitRepository docs describe how sources are polled.\n- **Immutable servers**: Martin Fowler's bliki entry \"ImmutableServer\" describes replacing rather than modifying servers, the practice containers made routine.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l3-iterators', 'l7-k8s-deploying', 'l7-cicd-delivery'],
    note: md(
      "A GitOps agent is a Kubernetes controller, and both Argo CD and Flux are written in Go on top of the same client libraries and reconcile pattern as Kubernetes' own controllers. The decision logic in the example and exercise is plain map diffing with sorted keys. The Go track's Level 7 deploys a Go service to Kubernetes and builds the delivery pipeline that would write to the config repository.",
    ),
  },
  summary: [
    'GitOps: desired state in Git, pulled and continuously reconciled by an agent inside the cluster.',
    'Sync applies differences, prune deletes what Git removed, self-heal reverts manual changes; prune and self-heal are opt-in in Argo CD.',
    'CI builds the image and commits its digest to a config repo; rollback is git revert; production credentials stay in the cluster.',
    'Immutable infrastructure replaces instances with new artifacts instead of patching them; state lives outside the instances.',
    'Leave fields owned by other controllers out of Git and keep plain secrets out of Git entirely.',
  ],
  furtherReading: [
    { title: 'OpenGitOps principles', url: 'https://opengitops.dev/', kind: 'official' },
    { title: 'Argo CD: automated sync policy', url: 'https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/', kind: 'official' },
    { title: 'Argo CD: declarative setup', url: 'https://argo-cd.readthedocs.io/en/stable/operator-manual/declarative-setup/', kind: 'official' },
    { title: 'Flux: Kustomization', url: 'https://fluxcd.io/flux/components/kustomize/kustomizations/', kind: 'official' },
    { title: 'Kubernetes docs: Controllers', url: 'https://kubernetes.io/docs/concepts/architecture/controller/', kind: 'official' },
    { title: 'Martin Fowler: ImmutableServer', url: 'https://martinfowler.com/bliki/ImmutableServer.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'In GitOps, Git is the only steering wheel: an agent inside the cluster keeps turning reality toward whatever the repository says. Any change made around the wheel, by hand, is either reverted or causes a tug-of-war.',
    questions: [
      'Is every field we put in Git owned only by Git, or does another controller (like an autoscaler) also write it?',
      'Is self-heal enabled, and what will it do to a manual hotfix?',
      'What will prune delete if a file is removed from the repository?',
      'How does a new image digest get into the config repository?',
      'Where do secrets come from, given that plain values must not be in Git?',
    ],
    approach: [
      'Separate the app repository (code, CI) from the config repository (desired state).',
      'Have CI build the image and open a commit or pull request that bumps the digest in config.',
      'Leave fields owned by other controllers, such as replicas under an autoscaler, out of the manifests or ignore their differences.',
      'Turn on prune and self-heal deliberately, knowing what they will delete or revert.',
      'Roll back with git revert, and manage secrets with sealed or externally referenced secrets.',
    ],
    rulesOfThumb: [
      'If it is not in Git, it will not survive the next sync.',
      'One owner per field: Git or a controller, never both.',
      'Production credentials stay inside the cluster; CI only writes to Git.',
      'Replace instances instead of patching them; keep state outside the instances.',
    ],
    misconceptions: [
      {
        myth: 'GitOps is just running kubectl apply from CI.',
        reality: 'GitOps pulls from inside the cluster and keeps reconciling, so it also corrects drift between deploys.',
      },
      {
        myth: 'A quick kubectl edit in production is fine during an incident.',
        reality: 'Self-heal will revert it, and without self-heal the cluster no longer matches Git.',
      },
    ],
    models: ['one-owner-per-resource', 'reversible-decisions', 'where-is-the-state'],
  },
}
