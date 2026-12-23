/**
 * Kubernetes architecture — control plane (API server, etcd, scheduler,
 * controller-manager) and worker nodes (kubelet, kube-proxy, container runtime).
 * User actions (apply, scale, delete a pod, fail/recover a node) expand into a
 * deterministic list of steps; each step is a full snapshot of the cluster, so
 * the stepper can walk backwards and forwards through the reconcile loop.
 */
import { useEffect, useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Tag, cx, type Kind } from '../ui.tsx'
import { deploymentYaml, linesWith } from '../snip.ts'

type Comp = 'kubectl' | 'api' | 'etcd' | 'sched' | 'cm' | 'kubelet' | 'runtime' | 'proxy' | 'nodectl'
type Phase = 'Pending' | 'ContainerCreating' | 'Running' | 'Terminating'
interface Pod { name: string; node: string | null; phase: Phase }
interface NodeS { name: string; ready: boolean }
interface World {
  deployed: boolean
  desired: number
  pods: Pod[]
  nodes: NodeS[]
  seq: number
}
interface Step {
  focus: Comp[]
  /** node names whose kubelet/runtime are involved */
  nodes?: string[]
  title: string
  text: string
  cmd: string
  w: World
}
type Action = { t: 'apply' } | { t: 'scale'; n: number } | { t: 'delete'; pod: string } | { t: 'fail'; node: string } | { t: 'recover'; node: string }

const RS = 'hello-7d9c5b8f4'
const SUFFIX = ['x2k4p', 'm9qzt', 'b7wfr', 'c4nnd', 't8hvl', 'q2jxs', 'r6pkw', 'z5dme', 'f3gya', 'k7uob', 'h2vce', 'w8nlr', 'p4sdj', 'g6tqa', 'n3ybk']

const init: World = {
  deployed: false,
  desired: 0,
  pods: [],
  nodes: [{ name: 'node-a', ready: true }, { name: 'node-b', ready: true }, { name: 'node-c', ready: true }],
  seq: 0,
}

const clone = (w: World): World => ({ ...w, pods: w.pods.map((p) => ({ ...p })), nodes: w.nodes.map((n) => ({ ...n })) })
const live = (w: World) => w.pods.filter((p) => p.phase !== 'Terminating')

/** Expand an action into steps starting from world `w0`. */
function expand(w0: World, a: Action): Step[] {
  const steps: Step[] = []
  let w = clone(w0)
  const push = (s: Omit<Step, 'w'>) => {
    steps.push({ ...s, w })
    w = clone(w)
  }

  /** Controller → scheduler → kubelet chain that converges actual to desired. */
  const reconcile = (why: string) => {
    const have = live(w).length
    if (have < w.desired) {
      const add = w.desired - have
      const names: string[] = []
      for (let i = 0; i < add; i++) {
        const name = `${RS}-${SUFFIX[w.seq++ % SUFFIX.length]}`
        names.push(name)
        w.pods.push({ name, node: null, phase: 'Pending' })
      }
      push({ focus: ['cm', 'api', 'etcd'], title: `ReplicaSet controller: desired ${w.desired}, actual ${have} → create ${add}`, text: `${why} The ReplicaSet controller (in kube-controller-manager) watches its ReplicaSet and Pods through the API server. It creates ${add} Pod object(s) from the template; they are stored in etcd with no node assigned (Pending).`, cmd: `kubectl get pods -l app=hello   # STATUS Pending` })
      const ready = w.nodes.filter((n) => n.ready)
      if (!ready.length) {
        push({ focus: ['sched'], title: 'Scheduler: no feasible node', text: 'Every node is NotReady, so filtering leaves no candidates. The Pods stay Pending until a node becomes schedulable.', cmd: 'kubectl describe pod <name>   # Events: FailedScheduling' })
        return
      }
      const chosen: string[] = []
      for (const name of names) {
        const count = (n: string) => live(w).filter((p) => p.node === n).length
        const best = [...ready].sort((x, y) => count(x.name) - count(y.name) || x.name.localeCompare(y.name))[0]
        const p = w.pods.find((q) => q.name === name)!
        p.node = best.name
        chosen.push(best.name)
      }
      push({ focus: ['sched', 'api'], title: 'Scheduler binds Pods to nodes', text: `kube-scheduler watches for Pods without a node, filters nodes that can run them (resources, taints, affinity), scores the rest and writes a Binding: ${names.map((n, i) => `${n.slice(-5)} → ${chosen[i]}`).join(', ')}. Here scoring simply spreads Pods across nodes.`, cmd: 'kubectl get pods -o wide   # NODE column filled in' })
      for (const name of names) w.pods.find((q) => q.name === name)!.phase = 'ContainerCreating'
      push({ focus: ['kubelet', 'runtime'], nodes: [...new Set(chosen)], title: 'kubelet starts containers via the CRI', text: 'Each kubelet watches for Pods bound to its node. It calls the container runtime (e.g. containerd) through the Container Runtime Interface: pull the image, create the Pod sandbox (network namespace), start the container.', cmd: 'kubectl get pods   # STATUS ContainerCreating' })
      for (const name of names) w.pods.find((q) => q.name === name)!.phase = 'Running'
      push({ focus: ['kubelet', 'api', 'proxy'], nodes: [...new Set(chosen)], title: `Running: actual ${live(w).length} = desired ${w.desired}`, text: 'The kubelet runs the probes and reports Pod status to the API server. Once Ready, the Pod IP is added to the Service\'s EndpointSlice and every kube-proxy updates its forwarding rules. The loop is converged until something changes.', cmd: 'kubectl get deploy hello   # READY 3/3' })
    } else if (have > w.desired) {
      const remove = live(w).slice(w.desired)
      for (const p of remove) p.phase = 'Terminating'
      push({ focus: ['cm', 'api', 'kubelet'], nodes: [...new Set(remove.map((p) => p.node!).filter(Boolean))], title: `ReplicaSet controller: desired ${w.desired}, actual ${have} → delete ${have - w.desired}`, text: 'Surplus Pods are marked for deletion. Their kubelets send SIGTERM, wait up to terminationGracePeriodSeconds (30s), then SIGKILL.', cmd: 'kubectl get pods   # STATUS Terminating' })
      w.pods = w.pods.filter((p) => p.phase !== 'Terminating')
      push({ focus: ['api', 'etcd'], title: `Converged: ${w.desired} Pods`, text: 'The kubelets confirm the containers stopped and the Pod objects are removed from etcd.', cmd: 'kubectl get pods -l app=hello' })
    }
  }

  switch (a.t) {
    case 'apply':
      push({ focus: ['kubectl', 'api'], title: 'kubectl apply sends the desired state', text: 'kubectl reads deployment.yaml and sends it to the API server over HTTPS. The API server authenticates the request, authorizes it (RBAC), runs admission controllers and validates the object.', cmd: 'kubectl apply -f deployment.yaml' })
      w.deployed = true
      push({ focus: ['api', 'etcd'], title: 'Stored in etcd', text: 'The API server persists the Deployment in etcd, the cluster\'s consistent key-value store. Nothing is running yet: you have only recorded what you want. Only the API server talks to etcd.', cmd: 'kubectl get deployment hello   # READY 0/3' })
      w.desired = 3
      push({ focus: ['cm', 'api'], title: 'Deployment controller creates a ReplicaSet', text: `The Deployment controller watches Deployments. It sees one with no matching ReplicaSet and creates ${RS} (replicas: 3) through the API server. The suffix is a hash of the Pod template.`, cmd: 'kubectl get rs -l app=hello' })
      reconcile('The new ReplicaSet wants 3 Pods and owns 0.')
      break
    case 'scale': {
      push({ focus: ['kubectl', 'api', 'etcd'], title: `Desired replicas: ${w.desired} → ${a.n}`, text: 'Scaling just changes spec.replicas on the Deployment. The API server stores the new desired state.', cmd: `kubectl scale deployment/hello --replicas=${a.n}` })
      w.desired = a.n
      push({ focus: ['cm'], title: 'Deployment controller updates the ReplicaSet', text: `The Deployment controller copies the new count to ${RS}.spec.replicas.`, cmd: 'kubectl get rs -l app=hello' })
      reconcile('The ReplicaSet controller compares its desired count with the Pods it owns.')
      break
    }
    case 'delete': {
      const p = w.pods.find((q) => q.name === a.pod)
      if (!p) return []
      p.phase = 'Terminating'
      push({ focus: ['kubectl', 'api', 'kubelet'], nodes: p.node ? [p.node] : [], title: `Pod ${a.pod.slice(-5)} deleted`, text: 'The API server sets a deletion timestamp. The kubelet on that node sends SIGTERM to the container (the Go server drains), then removes it. You deleted the Pod, not the desired state.', cmd: `kubectl delete pod ${a.pod}` })
      w.pods = w.pods.filter((q) => q.name !== a.pod)
      push({ focus: ['api', 'etcd'], title: 'Pod object removed', text: `Actual state is now ${live(w).length} Pods while the ReplicaSet still says ${w.desired}.`, cmd: 'kubectl get pods --watch' })
      reconcile('The ReplicaSet controller notices the difference: this is the reconcile loop.')
      break
    }
    case 'fail': {
      const n = w.nodes.find((x) => x.name === a.node)!
      n.ready = false
      push({ focus: ['kubelet', 'nodectl'], nodes: [a.node], title: `${a.node} stops responding`, text: 'The kubelet on the node stops renewing its Lease (heartbeat). After the node-monitor grace period the node lifecycle controller marks the node NotReady and taints it (node.kubernetes.io/unreachable).', cmd: `kubectl get nodes   # ${a.node} NotReady` })
      const lost = w.pods.filter((p) => p.node === a.node)
      for (const p of lost) p.phase = 'Terminating'
      push({ focus: ['nodectl', 'api'], title: `Evicting ${lost.length} Pod(s) from ${a.node}`, text: 'Pods tolerate the unreachable taint for 300s by default (tolerationSeconds added by admission). After that they are marked for deletion. The kubelet cannot confirm, so they show as Terminating; the ReplicaSet no longer counts them.', cmd: 'kubectl get pods -o wide' })
      reconcile('Pods marked for deletion do not count towards the ReplicaSet.')
      break
    }
    case 'recover': {
      const n = w.nodes.find((x) => x.name === a.node)!
      n.ready = true
      w.pods = w.pods.filter((p) => !(p.node === a.node && p.phase === 'Terminating'))
      push({ focus: ['kubelet', 'api', 'nodectl'], nodes: [a.node], title: `${a.node} is Ready again`, text: 'The kubelet reconnects, finds its old Pods deleted and cleans them up. Nothing moves back: the scheduler only places new Pods, it does not rebalance running ones.', cmd: 'kubectl get nodes' })
      break
    }
  }
  return steps
}

const START: Step = { focus: [], title: 'An empty cluster', text: 'Three worker nodes and a control plane. Click "kubectl apply" to declare a Deployment with 3 replicas, then watch each component do its part.', cmd: 'kubectl get nodes', w: init }

const compKind: Record<Comp, Kind> = { kubectl: 'req', api: 'control', etcd: 'state', sched: 'control', cm: 'control', kubelet: 'workload', runtime: 'workload', proxy: 'network', nodectl: 'control' }

function phaseTag(p: Pod) {
  if (p.phase === 'Running') return <Tag tone="ok">Running</Tag>
  if (p.phase === 'Terminating') return <Tag tone="err" icon="✕">Terminating</Tag>
  if (p.phase === 'ContainerCreating') return <Tag tone="info" icon="◔">Creating</Tag>
  return <Tag tone="warn" icon="◌">Pending</Tag>
}

function getPods(w: World) {
  const rows = ['NAME                     READY   STATUS              NODE']
  for (const p of w.pods) rows.push(`${p.name.padEnd(24)} ${p.phase === 'Running' ? '1/1' : '0/1'}     ${p.phase.padEnd(19)} ${p.node ?? '<none>'}`)
  if (!w.pods.length) rows.push('No resources found in default namespace.')
  return rows.join('\n')
}

export default function K8sArchitecture() {
  const [steps, setSteps] = useState<Step[]>([START])
  const st = useStepper(steps.length, 1500)
  const [jump, setJump] = useState<number | null>(null)
  useEffect(() => {
    if (jump !== null && jump < steps.length) {
      st.setIndex(jump)
      st.setPlaying(true)
      setJump(null)
    }
  }, [jump, steps.length, st])
  const cur = steps[Math.min(st.index, steps.length - 1)]
  const w = cur.w
  const busy = st.index < steps.length - 1

  const run = (a: Action) => {
    const base = steps.slice(0, st.index + 1)
    const more = expand(base[base.length - 1].w, a)
    if (!more.length) return
    setSteps([...base, ...more])
    setJump(base.length)
  }
  const reset = () => { setSteps([START]); st.reset() }
  const f = (c: Comp) => cur.focus.includes(c)

  const compBox = (c: Comp, title: string, sub: string) => (
    <NodeBox kind={compKind[c]} title={title} sub={sub} active={f(c)} status={f(c) ? <Tag tone="info" icon="▶">active</Tag> : undefined} />
  )

  const yamlMarks = useMemo(() => linesWith(deploymentYaml, 'replicas:', 'matchLabels:', 'image:'), [])
  const world = w

  return (
    <Scenario
      title="Kubernetes architecture: the reconcile loop"
      intro={<>You never tell Kubernetes <i>what to do</i>; you store <i>what you want</i> in the API server and independent controllers keep moving the actual state towards it. Trigger an action and step through which component reacts.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Btn variant="primary" onClick={() => run({ t: 'apply' })} disabled={world.deployed || busy}>kubectl apply</Btn>
            <Btn onClick={() => run({ t: 'scale', n: Math.min(world.desired + 2, 7) })} disabled={!world.deployed || busy || world.desired >= 7}>scale +2</Btn>
            <Btn onClick={() => run({ t: 'scale', n: Math.max(world.desired - 2, 1) })} disabled={!world.deployed || busy || world.desired <= 1}>scale −2</Btn>
            {world.nodes.map((n) => (
              <Btn key={n.name} variant={n.ready ? 'danger' : 'default'} onClick={() => run({ t: n.ready ? 'fail' : 'recover', node: n.name })} disabled={busy || (n.ready && world.nodes.filter((x) => x.ready).length === 1)}>
                {n.ready ? `fail ${n.name}` : `recover ${n.name}`}
              </Btn>
            ))}
            <Btn onClick={reset}>⟲ Reset</Btn>
          </ControlBar>
          <ControlBar>
            <StepControls s={st} label="Cluster event steps" />
            {busy && <span className="text-xs text-ink-3">Finish (or step to the end of) the current action to trigger another.</span>}
          </ControlBar>
        </div>
      }
      main={
        <>
          <Narration title={cur.title}>{cur.text}</Narration>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Tag tone="info" icon="⌗">desired {w.desired}</Tag>
            <Tag tone={live(w).filter((p) => p.phase === 'Running').length === w.desired ? 'ok' : 'warn'} icon="●">running {live(w).filter((p) => p.phase === 'Running').length}</Tag>
            <span className="text-xs text-ink-3">{w.desired === live(w).filter((p) => p.phase === 'Running').length ? 'converged' : 'reconciling…'}</span>
          </div>
          <div className="grid gap-2 @lg:grid-cols-[9rem_minmax(0,1fr)]">
            <NodeBox kind="req" title="kubectl" sub="you, outside the cluster" active={f('kubectl')} />
            <Region label="Control plane" tone="control">
              <div className="grid gap-1.5 @md:grid-cols-2">
                {compBox('api', 'kube-apiserver', 'the only door; REST + watch')}
                {compBox('etcd', 'etcd', 'consistent key-value store')}
                {compBox('sched', 'kube-scheduler', 'assigns Pods to nodes')}
                <NodeBox kind="control" title="kube-controller-manager" sub="Deployment, ReplicaSet, node lifecycle… controllers" active={f('cm') || f('nodectl')} status={f('cm') || f('nodectl') ? <Tag tone="info" icon="▶">active</Tag> : undefined} />
              </div>
            </Region>
          </div>
          <div className="grid gap-2 @xl:grid-cols-3">
            {w.nodes.map((n) => {
              const on = cur.nodes?.includes(n.name)
              const pods = w.pods.filter((p) => p.node === n.name)
              return (
                <Region key={n.name} label={<>{n.name} {n.ready ? <Tag tone="ok">Ready</Tag> : <Tag tone="err">NotReady</Tag>}</>} tone="workload" className={cx(!n.ready && 'opacity-70')}>
                  <div className="space-y-1">
                    <div className="grid grid-cols-3 gap-1 text-[11px]">
                      {(['kubelet', 'proxy', 'runtime'] as const).map((c) => (
                        <div key={c} className={cx('rounded border px-1 py-0.5 text-center', on && f(c) ? 'border-accent bg-accent-soft font-semibold text-ink' : 'border-line text-ink-3')}>
                          {c === 'proxy' ? 'kube-proxy' : c === 'runtime' ? 'containerd' : 'kubelet'}
                        </div>
                      ))}
                    </div>
                    <ul className="space-y-1" aria-label={`Pods on ${n.name}`}>
                      {pods.length === 0 && <li className="text-xs text-ink-3">(no pods)</li>}
                      {pods.map((p) => (
                        <li key={p.name}>
                          <NodeBox
                            kind="workload"
                            title={`…${p.name.slice(-5)}`}
                            sub="app=hello"
                            status={phaseTag(p)}
                            dashed={p.phase !== 'Running'}
                            dim={p.phase === 'Terminating'}
                            onClick={!busy && p.phase === 'Running' && st.index === steps.length - 1 ? () => run({ t: 'delete', pod: p.name }) : undefined}
                            ariaLabel={p.phase === 'Running' && !busy ? `Delete pod ${p.name}` : undefined}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                </Region>
              )
            })}
          </div>
          {w.pods.some((p) => p.node === null) && (
            <p className="text-xs text-ink-3">Unscheduled: {w.pods.filter((p) => p.node === null).map((p) => `…${p.name.slice(-5)} (Pending)`).join(', ')}</p>
          )}
          {world.deployed && !busy && <p className="text-xs text-ink-3">Tip: click a Running pod to <b>kubectl delete</b> it.</p>}
        </>
      }
      side={
        <ConfigPanel
          label="Commands and manifest"
          files={[
            { name: 'terminal', lang: 'shell', code: `$ ${cur.cmd}\n\n$ kubectl get pods -o wide\n${getPods(w)}`, mark: [1], note: 'Output reconstructed from the model (columns trimmed).' },
            { name: 'deployment.yaml', lang: 'yaml', code: deploymentYaml, mark: yamlMarks, note: <>Desired state: <code>replicas</code>, the <code>selector</code> that says which Pods belong to it, and the Pod template.</> },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'client' }, { kind: 'control', label: 'control plane component' }, { kind: 'state', label: 'cluster state (etcd)' }, { kind: 'workload', label: 'node / pod' }]} />}
      guide={[
        { try: 'Click kubectl apply and step through with →.', observe: 'Nothing runs until four different components have each done one small job: store, create ReplicaSet, create Pods, bind, start.', why: 'Every component watches the API server for objects it cares about and acts independently. There is no central script.' },
        { try: 'When converged, click a Running pod to delete it.', observe: 'A replacement with a new name appears, possibly on another node.', why: 'The ReplicaSet controller only compares counts: desired 3, actual 2 → create 1. Pods are cattle, not pets.' },
        { try: 'Scale +2, then fail a node.', observe: 'Pods on the failed node are evicted (after the default 300s toleration) and recreated elsewhere. Recovering the node does not move them back.', why: 'Self-healing comes from the same loop. Rebalancing is not automatic; the scheduler only places new Pods.' },
        { try: 'Fail two nodes, then scale up.', observe: 'All new Pods land on the single healthy node.', why: 'Filtering removes NotReady nodes. In a real cluster resource requests may make some Pods unschedulable (Pending).' },
      ]}
      assumptions={
        <ul>
          <li>One Deployment, three identical nodes. Scheduling simply spreads Pods to the node with the fewest; the real scheduler runs filter and score plugins (resources, affinity, taints, topology spread).</li>
          <li>Each step collapses many watch events and API calls; real timings range from milliseconds (controllers) to seconds (image pulls) to minutes (node eviction).</li>
          <li>Node failure: the kubelet heartbeats via a Lease object; after the node-monitor grace period the node becomes NotReady, and Pods are evicted after their unreachable toleration (300s by default).</li>
          <li>The scheduler and controller-manager also talk only to the API server; arrows to etcd always go through kube-apiserver.</li>
          <li>The control plane is shown as single instances; production control planes run replicated API servers and an etcd cluster (usually 3 or 5 members).</li>
        </ul>
      }
      docs={[
        { label: 'Kubernetes components', url: 'https://kubernetes.io/docs/concepts/overview/components/' },
        { label: 'Controllers and the control loop', url: 'https://kubernetes.io/docs/concepts/architecture/controller/' },
        { label: 'ReplicaSet', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/' },
        { label: 'Kubernetes scheduler', url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/' },
        { label: 'Container Runtime Interface (CRI)', url: 'https://kubernetes.io/docs/concepts/architecture/cri/' },
        { label: 'Nodes: heartbeats and node controller', url: 'https://kubernetes.io/docs/concepts/architecture/nodes/' },
        { label: 'Taints and tolerations (eviction)', url: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/' },
        { label: 'kubectl scale', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_scale/' },
      ]}
    />
  )
}
