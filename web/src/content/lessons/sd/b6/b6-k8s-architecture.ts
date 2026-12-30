import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"sort"
)

// A toy control plane. The Store plays the API server + etcd; each
// controller reads the WHOLE current state and acts to close the gap.
type Pod struct {
	Name string
	Node string // "" means not scheduled yet (Pending)
	CPU  int    // CPU request in millicores
}

type Node struct {
	Name  string
	Ready bool
	CPU   int // allocatable millicores
}

type Store struct {
	Replicas int // desired state (spec)
	Pods     map[string]*Pod
	Nodes    []*Node
	nextID   int
}

func (s *Store) pods() []*Pod {
	out := make([]*Pod, 0, len(s.Pods))
	for _, p := range s.Pods {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func (s *Store) requested(node string) int {
	sum := 0
	for _, p := range s.Pods {
		if p.Node == node {
			sum += p.CPU
		}
	}
	return sum
}

// Node lifecycle controller: pods on a NotReady node are evicted.
func (s *Store) evictLost() (acted bool) {
	for _, n := range s.Nodes {
		for _, p := range s.pods() {
			if !n.Ready && p.Node == n.Name {
				delete(s.Pods, p.Name)
				fmt.Printf("  node-lifecycle: evict %s from %s (NotReady)\\n", p.Name, n.Name)
				acted = true
			}
		}
	}
	return acted
}

// ReplicaSet controller: make the pod count match spec.replicas.
func (s *Store) reconcileReplicas() (acted bool) {
	for len(s.Pods) < s.Replicas {
		s.nextID++
		name := fmt.Sprintf("web-%d", s.nextID)
		s.Pods[name] = &Pod{Name: name, CPU: 500}
		fmt.Println("  replicaset: create", name)
		acted = true
	}
	return acted
}

// Scheduler: bind each Pending pod to the Ready node with the most free CPU.
func (s *Store) schedule() (acted bool) {
	for _, p := range s.pods() {
		if p.Node != "" {
			continue
		}
		var best *Node
		bestFree := -1
		for _, n := range s.Nodes {
			free := n.CPU - s.requested(n.Name)
			if n.Ready && free >= p.CPU && free > bestFree {
				best, bestFree = n, free
			}
		}
		if best == nil {
			fmt.Printf("  scheduler: %s stays Pending (no node has %dm CPU free)\\n", p.Name, p.CPU)
			continue
		}
		p.Node = best.Name
		fmt.Printf("  scheduler: bind %s -> %s\\n", p.Name, best.Name)
		acted = true
	}
	return acted
}

func (s *Store) reconcile(event string) {
	fmt.Println(event)
	a := s.evictLost()
	b := s.reconcileReplicas()
	c := s.schedule()
	if !a && !b && !c {
		fmt.Println("  nothing to do: actual == desired")
	}
}

func main() {
	s := &Store{Pods: map[string]*Pod{}, Nodes: []*Node{
		{Name: "node-a", Ready: true, CPU: 1000},
		{Name: "node-b", Ready: true, CPU: 1000},
		{Name: "node-c", Ready: true, CPU: 1000},
	}}

	s.Replicas = 3
	s.reconcile("apply: replicas=3")
	s.reconcile("resync (no change)")

	s.Nodes[1].Ready = false
	s.reconcile("node-b stops reporting")

	s.Replicas = 5
	s.reconcile("apply: replicas=5")

	s.Nodes[1].Ready = true
	s.reconcile("node-b is Ready again")
}
`

const schedStarter = `package main

import (
	"errors"
	"fmt"
	"slices"
)

var ErrUnschedulable = errors.New("unschedulable")

// Node is what the scheduler knows about a node: allocatable capacity and
// the sum of the requests of pods already bound to it.
type Node struct {
	Name           string
	Ready          bool
	AllocCPU       int64    // millicores
	AllocMem       int64    // bytes
	ReqCPU, ReqMem int64    // already requested by bound pods
	Taints         []string // e.g. "dedicated=gpu:NoSchedule"
}

type Pod struct {
	Name        string
	CPU, Mem    int64    // requests
	Tolerations []string // a toleration equal to a taint string tolerates it
}

// Schedule returns the name of the node the pod should be bound to.
// Filter: Ready, enough unrequested CPU AND memory, every taint tolerated.
// Score: after placing the pod, (freeCPU*100/AllocCPU + freeMem*100/AllocMem) / 2
// with integer division; highest score wins, ties go to the smaller name.
// No feasible node: an error wrapping ErrUnschedulable.
func Schedule(p Pod, nodes []Node) (string, error) {
	// TODO: filter the nodes, score the feasible ones, pick the best.
	_ = slices.Contains[[]string]
	return "", nil
}

func main() {
	nodes := []Node{
		{Name: "node-a", Ready: true, AllocCPU: 2000, AllocMem: 4 << 30, ReqCPU: 1500, ReqMem: 1 << 30},
		{Name: "node-b", Ready: true, AllocCPU: 2000, AllocMem: 4 << 30, ReqCPU: 500, ReqMem: 3 << 30},
	}
	fmt.Println(Schedule(Pod{Name: "web-1", CPU: 250, Mem: 256 << 20}, nodes))
}
`

const schedSolution = `package main

import (
	"errors"
	"fmt"
	"slices"
)

var ErrUnschedulable = errors.New("unschedulable")

// Node is what the scheduler knows about a node: allocatable capacity and
// the sum of the requests of pods already bound to it.
type Node struct {
	Name           string
	Ready          bool
	AllocCPU       int64    // millicores
	AllocMem       int64    // bytes
	ReqCPU, ReqMem int64    // already requested by bound pods
	Taints         []string // e.g. "dedicated=gpu:NoSchedule"
}

type Pod struct {
	Name        string
	CPU, Mem    int64    // requests
	Tolerations []string // a toleration equal to a taint string tolerates it
}

// Schedule returns the name of the node the pod should be bound to.
// Filter: Ready, enough unrequested CPU AND memory, every taint tolerated.
// Score: after placing the pod, (freeCPU*100/AllocCPU + freeMem*100/AllocMem) / 2
// with integer division; highest score wins, ties go to the smaller name.
// No feasible node: an error wrapping ErrUnschedulable.
func Schedule(p Pod, nodes []Node) (string, error) {
	best, bestScore := "", int64(-1)
	for _, n := range nodes {
		if !n.Ready {
			continue
		}
		freeCPU := n.AllocCPU - n.ReqCPU - p.CPU
		freeMem := n.AllocMem - n.ReqMem - p.Mem
		if freeCPU < 0 || freeMem < 0 {
			continue
		}
		tolerated := true
		for _, t := range n.Taints {
			if !slices.Contains(p.Tolerations, t) {
				tolerated = false
				break
			}
		}
		if !tolerated {
			continue
		}
		score := (freeCPU*100/n.AllocCPU + freeMem*100/n.AllocMem) / 2
		if score > bestScore || (score == bestScore && n.Name < best) {
			best, bestScore = n.Name, score
		}
	}
	if best == "" {
		return "", fmt.Errorf("%w: 0/%d nodes are available for %s", ErrUnschedulable, len(nodes), p.Name)
	}
	return best, nil
}

func main() {
	nodes := []Node{
		{Name: "node-a", Ready: true, AllocCPU: 2000, AllocMem: 4 << 30, ReqCPU: 1500, ReqMem: 1 << 30},
		{Name: "node-b", Ready: true, AllocCPU: 2000, AllocMem: 4 << 30, ReqCPU: 500, ReqMem: 3 << 30},
	}
	fmt.Println(Schedule(Pod{Name: "web-1", CPU: 250, Mem: 256 << 20}, nodes))
}
`

const schedTest = `package main

import (
	"errors"
	"testing"
)

const gi = int64(1) << 30

func node(name string, cpuUsed, memUsed int64, taints ...string) Node {
	return Node{Name: name, Ready: true, AllocCPU: 2000, AllocMem: 4 * gi, ReqCPU: cpuUsed, ReqMem: memUsed, Taints: taints}
}

func TestSchedule(t *testing.T) {
	small := Pod{Name: "web", CPU: 500, Mem: gi}
	tests := []struct {
		name  string
		pod   Pod
		nodes []Node
		want  string
	}{
		{"least allocated wins", small, []Node{node("a", 1000, gi), node("b", 0, gi)}, "b"},
		{"memory counts too", small, []Node{node("a", 0, 3*gi), node("b", 1000, 0)}, "b"},
		{"tie goes to smaller name", small, []Node{node("z", 0, 0), node("m", 0, 0)}, "m"},
		{"not ready filtered", small, []Node{{Name: "a", Ready: false, AllocCPU: 2000, AllocMem: 4 * gi}, node("b", 1400, 2*gi)}, "b"},
		{"not enough cpu filtered", small, []Node{node("a", 1600, 0), node("b", 1500, 3*gi)}, "b"},
		{"exact fit is feasible", small, []Node{node("a", 1500, 3*gi)}, "a"},
		{"taint repels", small, []Node{node("a", 0, 0, "dedicated=gpu:NoSchedule"), node("b", 1000, 2*gi)}, "b"},
		{"toleration allows", Pod{Name: "train", CPU: 500, Mem: gi, Tolerations: []string{"dedicated=gpu:NoSchedule"}},
			[]Node{node("a", 0, 0, "dedicated=gpu:NoSchedule"), node("b", 1000, 2*gi)}, "a"},
	}
	for _, tt := range tests {
		got, err := Schedule(tt.pod, tt.nodes)
		if err != nil || got != tt.want {
			t.Errorf("%s: Schedule = %q, %v; want %q, nil", tt.name, got, err, tt.want)
		}
	}
}

func TestUnschedulable(t *testing.T) {
	big := Pod{Name: "big", CPU: 4000, Mem: gi}
	for _, nodes := range [][]Node{nil, {node("a", 0, 0)}, {node("a", 0, 0, "x=y:NoSchedule")}} {
		if got, err := Schedule(big, nodes); !errors.Is(err, ErrUnschedulable) {
			t.Errorf("Schedule(big, %d nodes) = %q, %v; want ErrUnschedulable", len(nodes), got, err)
		}
	}
	tainted := Pod{Name: "web", CPU: 100, Mem: 1}
	if _, err := Schedule(tainted, []Node{node("a", 0, 0, "x=y:NoSchedule")}); !errors.Is(err, ErrUnschedulable) {
		t.Errorf("untolerated taint: err = %v, want ErrUnschedulable", err)
	}
}
`

export const lesson: Lesson = {
  id: 'b6-k8s-architecture',
  moduleId: 'b6-m3-kubernetes',
  title: 'Kubernetes architecture',
  minutes: 16,
  glossary: ['sd-reconciliation-loop', 'sd-pod', 'sd-taint-toleration', 'sd-lease', 'sd-leader-election'],
  objectives: [
    'Name the control plane and node components and what each one owns',
    'Explain why only the API server talks to etcd and how components coordinate by watching objects',
    'Describe a reconciliation loop and why level-triggered controllers survive missed events',
    'Explain how the scheduler filters and scores nodes using resource requests, and why a pod stays Pending',
  ],
  skills: ['cloud', 'distributed'],
  intro: md(
    "The previous lesson used Kubernetes objects (Deployments, Services, probes) as a user. This one opens the box. Kubernetes is not one program: it is a handful of independent processes that never call each other's functions. They share one thing, a **database of objects** behind an HTTP API, and each process watches that database and nudges the real world toward what it says.",
    "That design explains almost every behaviour you will meet in production: why `kubectl apply` returns before anything has happened, why a pod can sit in `Pending` for minutes, why a lost node's pods reappear elsewhere only after a delay, and why a controller that crashes simply carries on when it restarts.",
  ),
  analogy: md(
    "Think of a restaurant run entirely through a **ticket rail**. Customers never talk to cooks. The waiter (the **API server**) writes every order on a ticket and pins it to the rail (stored in **etcd**). The expediter (the **scheduler**) reads unassigned tickets and writes a station on each. Each station cook (a **kubelet**) watches the rail for tickets with its station on them, cooks, and writes \"served\" back on the ticket. The manager (the **controller manager**) walks the floor comparing \"table 7 ordered three plates\" with \"two plates on table 7\" and writes a new ticket for the missing one.",
    "If the expediter goes on a break, nothing is lost: the tickets are still on the rail when they return. That is the whole trick.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    caption: md(
      "Simulation (model). Apply a Deployment and step through the chain: `kubectl` → API server → etcd, the Deployment controller creating a ReplicaSet, the ReplicaSet controller creating Pods, the scheduler binding them to nodes, and each kubelet starting containers through the CRI. Then delete a pod, scale, or fail a node and watch each component react only to what it observes in the API.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'pods' } },
      caption: md("Simulation (model). The node side of the picture: once a pod is bound, the kubelet runs init containers, sidecars and the app container, runs the probes, and reports status back to the API server."),
    },
  ],
  internals: md(
    "### Control plane",
    "- **kube-apiserver**: the front door. Authenticates and authorizes every request, runs admission (defaulting, validation, policy), and persists objects. It is stateless and horizontally scalable, and it is the **only** component that reads or writes etcd.\n- **etcd**: a strongly consistent key-value store replicated with Raft. It holds every object; lose it without a backup and you lose the cluster's desired state. Run 3 or 5 members so a majority survives a failure (B4 consensus lesson).\n- **kube-scheduler**: watches for pods with no `spec.nodeName` and writes a binding choosing a node.\n- **kube-controller-manager**: one binary running dozens of controllers (Deployment, ReplicaSet, Job, EndpointSlice, Node lifecycle, Namespace...). **cloud-controller-manager** hosts the controllers that talk to a cloud API (load balancers, node addresses, routes).",
    "### Every node",
    "- **kubelet**: watches pods bound to its node, starts their containers through the Container Runtime Interface (containerd, CRI-O), mounts volumes, runs probes, reports pod and node status, and renews a heartbeat **Lease** object.\n- **kube-proxy** (or an eBPF replacement such as Cilium): programs the node's packet rules so Service virtual IPs reach ready endpoints.\n- **container runtime**: pulls images and creates the namespaced, cgroup-limited processes from the containers lesson.",
    "### Coordination by watching",
    "Components do not send each other commands. Each one **lists** the objects it cares about, then **watches** for changes from that point on (every object carries a `resourceVersion`; a watch resumes from one). Writes use optimistic concurrency: an update that carries a stale `resourceVersion` is rejected with `409 Conflict`, and the writer re-reads and retries. The scheduler and controller manager run several replicas for availability, but only the one holding a leader-election **Lease** acts.",
    "### The reconcile loop",
    fence(`for each change notification (or periodic resync):
	desired := object.spec            // what someone asked for
	actual  := what exists right now   // listed from the API / the world
	if actual != desired { act; write status }`, 'text'),
    "Controllers are **level-triggered**: they compare whole states, not individual events. If a watch event is lost or the controller restarts, the next pass still sees the difference and fixes it. An edge-triggered design (\"+1 pod on every create event\") would drift forever after one missed event.",
    "### Scheduling: filter, then score",
    "For each pending pod the scheduler (1) **filters** out nodes that cannot run it: not Ready, not enough *unrequested* CPU or memory, an untolerated taint, a failed node-affinity rule; then (2) **scores** the survivors (by default the `NodeResourcesFit` plugin prefers the least-allocated node, alongside spreading and affinity scores) and binds the pod to the best one. It counts **requests**, never live usage: a node at 5% CPU with all its CPU requested is full. If no node passes the filter, the pod stays `Pending` with an event like `0/3 nodes are available: 3 Insufficient cpu.`",
    "### When a node disappears",
    "If a kubelet stops renewing its Lease, the node lifecycle controller marks the node `NotReady`/`Unknown` and taints it. Pods get a default toleration of 300 seconds for those taints, so by default they are evicted only after about five minutes, and only then does the ReplicaSet controller create replacements. Stateless services therefore want more than one replica spread across nodes and zones.",
  ),
  deepDive: md(
    "### Extending the control plane: CRDs and operators",
    "A CustomResourceDefinition adds a new object type (say `PostgresCluster`) to the API server, stored in etcd like any built-in kind. An **operator** is a controller you write, usually in Go with `client-go` or controller-runtime, that reconciles those objects: same list/watch/compare/act loop, same level-triggered rules, same leader election. That is why most of the Kubernetes ecosystem is written in Go.",
    "### What `kubectl apply` really does",
    "`kubectl apply` sends the object (with server-side apply, the API server merges your fields and records you as their field manager). It returns when the object is **stored**, not when pods run. `kubectl rollout status` and `kubectl get events` are how you watch the controllers catch up.",
  ),
  tradeoffs: md(
    "### Declarative reconciliation vs imperative orchestration",
    "- **Reconcile loops** (Kubernetes, and IaC tools later in this level) self-heal, tolerate component restarts and make the system's intent inspectable. Cost: eventual consistency (\"applied\" is not \"done\"), behaviour that emerges from several controllers acting independently, and debugging that means reading events and status from many objects.\n- **Imperative scripts** (\"ssh to host 3, start container\") are easier to follow step by step and finish deterministically, but every failure path must be handled by hand and nothing repairs drift afterwards.",
    "### Running the control plane yourself vs managed",
    "A self-managed control plane means operating etcd (backups, compaction, quorum), API server certificates and upgrades every few months. Managed Kubernetes (EKS, GKE, AKS) runs the control plane for a fee; you still own nodes or node pools, add-ons and everything you deploy. For a few services, a managed container platform without Kubernetes (Cloud Run, ECS/Fargate, Azure Container Apps) removes even that.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `apply: replicas=3
  replicaset: create web-1
  replicaset: create web-2
  replicaset: create web-3
  scheduler: bind web-1 -> node-a
  scheduler: bind web-2 -> node-b
  scheduler: bind web-3 -> node-c
resync (no change)
  nothing to do: actual == desired
node-b stops reporting
  node-lifecycle: evict web-2 from node-b (NotReady)
  replicaset: create web-4
  scheduler: bind web-4 -> node-a
apply: replicas=5
  replicaset: create web-5
  replicaset: create web-6
  scheduler: bind web-5 -> node-c
  scheduler: web-6 stays Pending (no node has 500m CPU free)
node-b is Ready again
  scheduler: bind web-6 -> node-b`,
  },
  walkthrough: [
    { lines: [8, 27], text: "The `Store` stands in for the API server and etcd: `Replicas` is desired state (a ReplicaSet's `spec.replicas`), `Pods` and `Nodes` are observed state. Real components would reach it only through list/watch and writes." },
    { lines: [48, 60], text: "The node lifecycle controller: pods bound to a `NotReady` node are evicted. (Real Kubernetes waits for the 300 s default toleration first; the toy evicts at once.)" },
    { lines: [62, 72], text: "The ReplicaSet controller compares the **count** of pods that exist with the desired count and creates the difference. It never asks \"what happened?\", only \"what is true now?\"." },
    { lines: [74, 97], text: "The scheduler: for each unbound pod, **filter** nodes (Ready, enough unrequested CPU) and **score** them (most free CPU wins; ties go to the first node). With no feasible node the pod stays Pending: nothing fails, it just waits." },
    { lines: [99, 107], text: "One reconcile pass runs every controller over the whole state. A pass that finds nothing to do is the normal, healthy case: running the loop again is always safe (idempotent)." },
    { lines: [116, 118], text: "Apply 3 replicas: three creates, three bindings spread across the nodes. The resync right after changes nothing." },
    { lines: [120, 121], text: "node-b stops heartbeating: its pod is evicted, the ReplicaSet controller sees 2 < 3 and creates `web-4`, and the scheduler places it. No component told another what to do; each reacted to state." },
    { lines: [123, 127], text: "Scaling to 5 needs 2.5 CPUs of requests on 2 CPUs of Ready capacity, so `web-6` stays Pending until node-b returns, then the scheduler binds it on the next pass." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'k8s-architecture' } },
    instructions: md(
      "**In the simulation:**",
      "1. Apply the Deployment, then fail a node. Watch which component notices first (the node stops reporting), which one acts on the pods, and which one places the replacements. Note that nothing happens to the pods until a controller observes the changed state.\n2. Scale up beyond what the remaining nodes can hold and find the scheduler's \"no feasible node\" step: the pod object exists, but has no node.",
      "**In the Go example (real execution):**",
      "1. Change the pod request on line 67 from `500` to `600`. Two pods no longer fit on one 1000m node: replay the output and see how many pods end up Pending after scaling to 5. Requests, not usage, decide placement.\n2. Replace line 102 (`b := s.reconcileReplicas()`) with `b := false`. Now evictions happen but nobody recreates pods: the cluster quietly runs fewer replicas than desired. Every reconciled property needs its own controller.",
    ),
  },
  production: md(
    "- **Back up etcd** (or use a managed control plane that does it) and test restores. Everything else in the control plane is stateless and can be rebuilt.\n- **Always set requests.** Pods without requests are scheduled as if they need nothing, pack onto one node, and are the first evicted under memory pressure.\n- **Spread replicas** across nodes and zones with `topologySpreadConstraints` and protect them during node drains with a PodDisruptionBudget; one node's failure should never take all replicas.\n- **Read events and conditions** when something is stuck: `kubectl describe pod` shows scheduler messages (`Insufficient cpu`, `untolerated taint`) and kubelet messages (`ImagePullBackOff`, probe failures).\n- **Keep within the version-skew policy** when upgrading: control plane first, then kubelets, which may lag the API server by a limited number of minor versions.",
  ),
  mistakes: [
    {
      title: 'Treating "applied" as "running"',
      wrong: `kubectl apply -f deploy.yaml
./run-smoke-tests.sh   # runs against the OLD pods`,
      right: `kubectl apply -f deploy.yaml
kubectl rollout status deployment/web --timeout=5m
./run-smoke-tests.sh`,
      explanation: "`apply` returns once the API server has stored the object. The controllers, scheduler and kubelets catch up asynchronously. Wait for the rollout (or for the conditions you need) before acting on the new version.",
    },
    {
      title: 'Expecting a busy-looking node to repel pods (or an idle one to accept them)',
      explanation: "The scheduler uses **requests**, not live CPU or memory usage. A node at 10% real usage whose CPU is fully requested gets no new pods (`Insufficient cpu`), while a node with tiny requests but heavy real load keeps receiving them. Set requests close to the real steady-state usage of each container.",
    },
    {
      title: 'Writing an edge-triggered controller',
      wrong: `onPodDeleted := func(p Pod) { createPod(p.Template) } // one-for-one`,
      right: `reconcile := func(rs ReplicaSet) {
	have := countMatching(listPods(), rs.Selector)
	for i := have; i < rs.Replicas; i++ { createPod(rs.Template) }
}`,
      explanation: "Reacting to individual events breaks as soon as an event is lost, duplicated or arrives after a restart. Use events only as a trigger to re-run a reconcile that reads the current state and computes the difference.",
    },
  ],
  bestPractices: [
    "Think in desired state: write objects, then observe status and events; never script \"start this pod on that node\".",
    "Give every container CPU and memory requests that reflect real usage; the scheduler cannot do better than its inputs.",
    "Run at least two replicas spread across nodes (and zones) for anything that must survive a node failure, and remember the default eviction delay of about five minutes.",
    "If you extend Kubernetes, write level-triggered, idempotent reconcilers with leader election, as the built-in controllers are.",
    "Prefer a managed control plane unless operating etcd and upgrades is a deliberate choice.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which component reads and writes etcd directly?",
      options: ['Every component, for speed', 'Only the kube-apiserver', 'The scheduler and the controller manager', 'Each kubelet, for its own pods'],
      answer: 1,
      explanation: "Only the API server talks to etcd. Everything else, including the scheduler, the controllers and every kubelet, lists, watches and writes through the API server, which applies authentication, authorization, admission and validation to every change.",
    },
    {
      kind: 'mcq',
      prompt: "A new pod has been `Pending` for 10 minutes with the event `0/3 nodes are available: 3 Insufficient memory.` Monitoring shows every node at about 40% memory use. What is the most likely explanation?",
      options: [
        'The nodes are lying about their memory',
        'The scheduler compares the pod\'s memory request with each node\'s allocatable memory minus the requests already placed there, not with live usage',
        'The kubelet refuses pods when memory use is above 30%',
        'etcd is out of memory',
      ],
      answer: 1,
      explanation: "Scheduling is based on requests. Existing pods have requested most of each node's allocatable memory even though they use less. Lower inflated requests, add nodes (or let a cluster autoscaler do it), or reduce the new pod's request.",
    },
    {
      kind: 'predict',
      prompt: "One controller counts events, the other lists what exists. What does this print?",
      code: `package main

import "fmt"

func main() {
	desired := 3
	// Three "pod created" events happened, but the second was dropped
	// (say the controller restarted while it was in flight).
	delivered := []bool{true, false, true}

	counted := 0 // edge-triggered: count the events you saw
	for _, ok := range delivered {
		if ok {
			counted++
		}
	}
	existing := 3 // level-triggered: list what exists now

	fmt.Println("edge:", counted, "-> create", desired-counted)
	fmt.Println("level:", existing, "-> create", desired-existing)
}
`,
      answer: `edge: 2 -> create 1
level: 3 -> create 0`,
      explanation: "The edge-triggered controller missed one event, so it believes only 2 pods exist and creates a 4th. The level-triggered controller lists the 3 pods that really exist and does nothing. This is why Kubernetes controllers use events only as a hint to re-run a full comparison.",
    },
    {
      kind: 'findbug',
      prompt: "This ReplicaSet-style reconcile is called on every change. After a few resyncs the cluster runs far more pods than `Replicas`. Which line is wrong?",
      code: `func reconcile(rs ReplicaSet, pods []Pod) []Action {
	have := 0
	for _, p := range pods {
		if matches(rs.Selector, p.Labels) && p.DeletionTimestamp == nil {
			have++
		}
	}
	var actions []Action
	for i := 0; i < rs.Replicas; i++ {
		actions = append(actions, Create(rs.Template))
	}
	for i := rs.Replicas; i < have; i++ {
		actions = append(actions, Delete(pods[i]))
	}
	return actions
}`,
      bugLines: [9],
      explanation: "The create loop ignores how many pods already exist: it creates `Replicas` new pods on every pass. It must start from `have`: `for i := have; i < rs.Replicas; i++`. A reconcile must be idempotent: running it again on a converged state produces no actions. (The delete loop also picks pods by index without filtering to matching ones, a second bug a real implementation would fix.)",
    },
  ],
  exercises: [
    {
      id: 'b6-k8s-arch-ex1',
      title: 'A tiny scheduler: filter and score',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Schedule(pod, nodes)` the way kube-scheduler works in two phases (simplified):",
        "- **Filter**: keep nodes that are `Ready`, have enough unrequested CPU **and** memory for the pod's requests (`Alloc - Req - podRequest >= 0`), and whose every taint appears in the pod's `Tolerations`.\n- **Score** each feasible node after hypothetically placing the pod: `(freeCPU*100/AllocCPU + freeMem*100/AllocMem) / 2` using integer division (a least-allocated score). The highest score wins; break ties by the smaller node name.\n- If no node is feasible, return an error wrapping `ErrUnschedulable`.",
      ),
      starter: schedStarter,
      solution: schedSolution,
      hints: [
        "Skip a node with `continue` as soon as one filter fails.",
        "`slices.Contains(p.Tolerations, taint)` checks one taint; every taint on the node must be tolerated.",
        "Track `best` and `bestScore` starting at -1; replace when `score > bestScore || (score == bestScore && n.Name < best)`.",
      ],
      check: { type: 'test', testCode: schedTest },
      expectedOutputDescription: "`go test` passes `TestSchedule` and `TestUnschedulable`.",
    },
  ],
  realWorld: md(
    "- **Borg lineage**: Google's Borg paper (EuroSys 2015) describes the cluster manager whose lessons shaped Kubernetes: declarative job specs, a central replicated store (Paxos in Borg, etcd/Raft in Kubernetes), and a scheduler that places work by requested resources.\n- **Documented components**: the Kubernetes docs' \"Cluster Architecture\" and \"Kubernetes Components\" pages list exactly the processes described here; the \"Controllers\" page frames each one as a control loop; the \"Nodes\" page documents node heartbeats via Lease objects; \"Taints and Tolerations\" documents the 300-second default toleration for `not-ready` and `unreachable` nodes.\n- **The operator pattern**: most databases, message brokers and certificate managers on Kubernetes ship as operators (CRD + Go controller), following the pattern in the Kubernetes docs' \"Operator pattern\" page.",
  ),
  goConnection: {
    lessons: ['l4-select-basics', 'l4-context-cancel', 'l4-once', 'l7-k8s-deploying', 'l2-errors'],
    note: md(
      "Kubernetes and nearly all of its controllers are written in Go. A real controller is a goroutine running a watch (a channel of events), a work queue and a `reconcile(ctx, key)` function that returns an error to be retried with backoff, all stopped through a `context.Context`. The example's `reconcile` is that function without the plumbing; the exercise's `Schedule` mirrors kube-scheduler's filter and score plugins. Errors wrap a sentinel (`ErrUnschedulable`) so callers can test with `errors.Is`.",
    ),
  },
  summary: [
    'The control plane is the API server (the only etcd client), etcd, the scheduler and the controller manager; every node runs a kubelet, kube-proxy and a container runtime.',
    'Components coordinate only through the API: list, watch, compare, write; optimistic concurrency with resourceVersion prevents lost updates.',
    'Controllers are level-triggered reconcile loops, so missed events and restarts do no lasting harm; "applied" means stored, not done.',
    'The scheduler filters nodes (readiness, requests, taints, affinity) and scores the rest; it counts requests, not usage, and leaves pods Pending when nothing fits.',
    'A lost node\'s pods are evicted after a default 300 s toleration, then replaced by their controllers.',
  ],
  furtherReading: [
    { title: 'Kubernetes docs: Cluster Architecture', url: 'https://kubernetes.io/docs/concepts/architecture/', kind: 'official' },
    { title: 'Kubernetes docs: Kubernetes Components', url: 'https://kubernetes.io/docs/concepts/overview/components/', kind: 'official' },
    { title: 'Kubernetes docs: Kubernetes Scheduler', url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/', kind: 'official' },
    { title: 'Kubernetes docs: Taints and Tolerations', url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/', kind: 'official' },
    { title: 'Kubernetes API Concepts (watch, resourceVersion)', url: 'https://kubernetes.io/docs/reference/using-api/api-concepts/', kind: 'official' },
    { title: 'Large-scale cluster management at Google with Borg', url: 'https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/', kind: 'book', note: 'EuroSys 2015 paper' },
  ],
  thinking: {
    model:
      "Kubernetes is a database of wishes plus a crowd of robots that keep comparing wishes to reality and nudging reality closer. Nothing talks to anything directly; everything reads and writes the API, so 'applied' only means the wish was written down.",
    questions: [
      'Which object holds the desired state, and which controller is responsible for making it true?',
      "Has that controller acted yet: what do the object's status and events say?",
      'If a pod is Pending, which scheduler filter failed: resources requested, taints, affinity, or node readiness?',
      'What happens if this controller misses an event or restarts?',
      'If a node disappears, how long until its pods are replaced?',
    ],
    approach: [
      'Start from the object you applied and follow ownership down: Deployment to ReplicaSet to Pods to node.',
      'Read status and events at each level to find the first one that is not converging.',
      'For scheduling issues, compare pod requests with node allocatable capacity, and check taints and affinity rules.',
      'When writing automation, make it level-triggered: read current state, compute the difference, act, and repeat.',
      'Use resourceVersion (optimistic concurrency) for writes so concurrent controllers do not overwrite each other.',
    ],
    rulesOfThumb: [
      'Wait for status, not for kubectl apply to return.',
      'The scheduler counts requests, not actual usage; set requests honestly.',
      'Design controllers to be safe to rerun from scratch at any time.',
      'Expect several minutes before pods from a lost node are rescheduled, unless you tune tolerations.',
    ],
    misconceptions: [
      {
        myth: 'kubectl apply succeeded, so the change is live.',
        reality: 'It only stored the desired state; controllers and the kubelet still have to make it true.',
      },
      {
        myth: 'The scheduler avoids busy nodes.',
        reality: 'It packs by requested resources, so a node with low requests but high real usage still receives pods.',
      },
    ],
    models: ['where-is-the-state', 'invariants-first', 'boundaries-and-contracts'],
  },
}
