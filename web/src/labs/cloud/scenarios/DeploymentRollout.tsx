/**
 * Deployment rollouts — RollingUpdate driven by maxSurge / maxUnavailable,
 * with the old and new ReplicaSets at every step; a failing readiness probe
 * stalls the rollout (ProgressDeadlineExceeded, no automatic rollback) and
 * `kubectl rollout undo` rolls back. Blue/green and canary are shown as
 * alternatives. The rolling algorithm is a simplified, deterministic version
 * of the Deployment controller's scale-up / scale-down rules.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Slider, Tag, Toggle, cx, Pop } from '../ui.tsx'
import { deploymentYaml, linesWith } from '../snip.ts'

type Ver = 'v1' | 'v2'
interface P { id: string; v: Ver; ready: boolean; term?: boolean }
interface Step { pods: P[]; title: string; text: string; tone?: 'ok' | 'err' | 'warn'; stalled?: boolean; done?: boolean }

const HASH: Record<Ver, string> = { v1: '6f8b9d4c7', v2: '7c4d2b5f9' }
const IMG: Record<Ver, string> = { v1: '1.4.2', v2: '1.5.0' }
const SUF = 'abcdefghjkmnpqrstuvwxyz'

/** Simplified Deployment controller: alternate scale-up of the target RS and scale-down of the others. */
function simulate(start: P[], target: Ver, replicas: number, surge: number, unavail: number, targetFails: boolean, counter: { n: number }): Step[] {
  const steps: Step[] = []
  let pods = start.map((p) => ({ ...p }))
  const isT = (p: P) => p.v === target
  const snap = (title: string, text: string, extra: Partial<Step> = {}) => steps.push({ pods: pods.map((p) => ({ ...p })), title, text, ...extra })
  const newPod = (): P => ({ id: `${HASH[target]}-${SUF[counter.n++ % SUF.length]}${SUF[(counter.n * 7) % SUF.length]}`, v: target, ready: false })
  const maxTotal = replicas + surge
  const minAvail = replicas - unavail
  for (let guard = 0; guard < 40; guard++) {
    pods = pods.filter((p) => !p.term)
    let changed = false
    // 1) scale up target RS
    const total = pods.length
    const tCount = pods.filter(isT).length
    const add = Math.max(0, Math.min(maxTotal - total, replicas - tCount))
    if (add > 0) {
      for (let i = 0; i < add; i++) pods.push(newPod())
      changed = true
      snap(`Scale up new ReplicaSet +${add}`, `Total Pods may reach replicas + maxSurge = ${maxTotal}. ${pods.length} exist now; the new Pods start NotReady.`)
    }
    // 2) readiness of target pods
    const pending = pods.filter((p) => isT(p) && !p.ready)
    if (pending.length) {
      if (!targetFails) {
        pending.forEach((p) => (p.ready = true))
        changed = true
        snap(`${pending.length} new Pod(s) pass readiness`, 'Only Ready (available) Pods count towards availability, so the old ReplicaSet can now shrink.')
      }
    }
    // 3) scale down others: unready ones first (they are not available anyway)
    const others = pods.filter((p) => !isT(p))
    const unhealthy = others.filter((p) => !p.ready)
    if (unhealthy.length) {
      unhealthy.forEach((p) => (p.term = true))
      changed = true
      snap(`Remove ${unhealthy.length} unavailable old Pod(s)`, 'Pods that are not Ready do not count as available, so deleting them first costs no availability.')
      pods = pods.filter((p) => !p.term)
    }
    const avail = pods.filter((p) => p.ready).length
    const canRemove = Math.max(0, Math.min(avail - minAvail, pods.filter((p) => !isT(p) && p.ready).length))
    if (canRemove > 0) {
      let n = canRemove
      for (const p of pods) if (n > 0 && !isT(p) && p.ready && !p.term) { p.term = true; n-- }
      changed = true
      snap(`Scale down old ReplicaSet −${canRemove}`, `Available Pods must stay ≥ replicas − maxUnavailable = ${minAvail}. ${avail} are available, so ${canRemove} old Pod(s) can go (SIGTERM, graceful drain).`)
    }
    const live = pods.filter((p) => !p.term)
    if (live.every(isT) && live.filter((p) => p.ready).length === replicas) {
      pods = live
      snap('Rollout complete', `All ${replicas} Pods run ${target === 'v2' ? 'the new' : 'the previous'} version. The old ReplicaSet is kept at 0 replicas for rollback (revisionHistoryLimit, default 10).`, { tone: 'ok', done: true })
      break
    }
    if (!changed) {
      snap('Rollout stuck', `New Pods never become Ready, so the controller cannot remove more old Pods without dropping below ${minAvail} available. After progressDeadlineSeconds (default 600s) the Deployment reports Progressing=False, reason ProgressDeadlineExceeded. Kubernetes does not roll back by itself.`, { tone: 'err', stalled: true })
      break
    }
  }
  return steps
}

function useRolling() {
  const [replicas, setReplicas] = useState(4)
  const [surge, setSurge] = useState(1)
  const [unavail, setUnavail] = useState(0)
  const [fails, setFails] = useState(false)
  const [undone, setUndone] = useState(false)
  const invalid = surge === 0 && unavail === 0

  const steps = useMemo<Step[]>(() => {
    const counter = { n: 0 }
    const v1: P[] = Array.from({ length: replicas }, () => ({ id: `${HASH.v1}-${SUF[counter.n++ % SUF.length]}q`, v: 'v1' as Ver, ready: true }))
    const first: Step = { pods: v1, title: `v1 running: ${replicas}/${replicas} Ready`, text: 'kubectl set image changes the Pod template, so the Deployment controller creates a new ReplicaSet (new template hash) at 0 replicas and starts the rolling update.' }
    if (invalid) return [first]
    const fwd = simulate(v1, 'v2', replicas, surge, unavail, fails, counter)
    const out = [first, ...fwd]
    const last = out[out.length - 1]
    if (undone && last.stalled) {
      out.push({ pods: last.pods, title: 'kubectl rollout undo', text: 'Rolling back sets the Pod template to the previous revision. The v1 ReplicaSet becomes the target and the same surge/unavailable rules apply in reverse.', tone: 'warn' })
      out.push(...simulate(last.pods, 'v1', replicas, surge, unavail, false, counter))
    }
    return out
  }, [replicas, surge, unavail, fails, undone, invalid])

  const st = useStepper(steps.length, 1300)
  const cur = steps[Math.min(st.index, steps.length - 1)]
  const atEnd = st.index >= steps.length - 1
  const stalled = steps.some((s) => s.stalled)
  const reset = (fn: () => void) => { fn(); setUndone(false); st.reset() }

  const rs = (v: Ver) => {
    const ps = cur.pods.filter((p) => p.v === v)
    return { total: ps.filter((p) => !p.term).length, ready: ps.filter((p) => p.ready && !p.term).length, ps }
  }
  const avail = cur.pods.filter((p) => p.ready && !p.term).length

  const yaml = deploymentYaml
    .replace('replicas: 3', `replicas: ${replicas}`)
    .replace('maxSurge: 1', `maxSurge: ${surge}`)
    .replace('maxUnavailable: 0', `maxUnavailable: ${unavail}`)
  const terminal = [
    '$ kubectl set image deployment/hello hello=ghcr.io/example/hello:1.5.0',
    '$ kubectl rollout status deployment/hello --timeout=10m',
    '',
    '$ kubectl get rs -l app=hello',
    'NAME                   DESIRED   CURRENT   READY',
    `hello-${HASH.v1}   ${String(rs('v1').total).padEnd(9)} ${String(rs('v1').total).padEnd(9)} ${rs('v1').ready}`,
    `hello-${HASH.v2}   ${String(rs('v2').total).padEnd(9)} ${String(rs('v2').total).padEnd(9)} ${rs('v2').ready}`,
    '',
    ...(stalled ? ['$ kubectl rollout undo deployment/hello', '$ kubectl rollout history deployment/hello'] : ['$ kubectl rollout history deployment/hello']),
  ].join('\n')

  const pod = (p: P) => (
    <li key={p.id}>
      <Pop className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px]', p.term ? 'border-dashed border-err/50 text-err line-through' : p.ready ? 'border-ok/50 text-ink' : 'border-dashed border-warn/60 text-ink-2')}>
        <span aria-hidden>{p.term ? '✕' : p.ready ? '●' : '◌'}</span>
        {p.v} …{p.id.slice(-2)}
        <span className="sr-only">{p.term ? 'terminating' : p.ready ? 'ready' : 'not ready'}</span>
      </Pop>
    </li>
  )

  return {
    controls: (
      <div className="space-y-2">
        <ControlBar>
          <Slider label="replicas" min={1} max={8} value={replicas} onChange={(v) => reset(() => setReplicas(v))} />
          <Slider label="maxSurge" min={0} max={4} value={surge} onChange={(v) => reset(() => setSurge(v))} />
          <Slider label="maxUnavailable" min={0} max={4} value={unavail} onChange={(v) => reset(() => setUnavail(v))} />
          <Toggle label="v2 fails readiness" checked={fails} onChange={(v) => reset(() => setFails(v))} />
        </ControlBar>
        <ControlBar>
          <StepControls s={st} label="Rollout steps" />
          {stalled && atEnd && !undone && <Btn variant="primary" onClick={() => setUndone(true)}>kubectl rollout undo</Btn>}
          {undone && <Btn onClick={() => reset(() => {})}>⟲ Reset rollout</Btn>}
        </ControlBar>
        {invalid && <p className="text-xs text-err">✕ The API server rejects this: maxUnavailable may not be 0 when maxSurge is 0 (the rollout could never make progress).</p>}
      </div>
    ),
    main: (
      <>
        <Narration title={cur.title} tone={cur.tone}>{cur.text}</Narration>
        <div className="flex flex-wrap gap-2 text-xs">
          <Tag tone={avail >= replicas - unavail ? 'ok' : 'err'} icon="●">available {avail} (min {replicas - unavail})</Tag>
          <Tag tone={cur.pods.filter((p) => !p.term).length <= replicas + surge ? 'info' : 'err'} icon="Σ">total {cur.pods.filter((p) => !p.term).length} (max {replicas + surge})</Tag>
        </div>
        <div className="grid gap-2 @md:grid-cols-2">
          {(['v1', 'v2'] as Ver[]).map((v) => (
            <Region key={v} tone="workload" label={<>ReplicaSet hello-{HASH[v]} · {v} ({IMG[v]}) · {rs(v).ready}/{rs(v).total} ready</>}>
              <ul className="flex min-h-7 flex-wrap gap-1" aria-label={`Pods of ${v}`}>
                {rs(v).ps.length ? rs(v).ps.map(pod) : <li className="text-xs text-ink-3">0 replicas</li>}
              </ul>
            </Region>
          ))}
        </div>
        <p className="text-xs text-ink-3">● Ready · ◌ NotReady · ✕ terminating (SIGTERM, then removed)</p>
      </>
    ),
    files: [
      { name: 'terminal', lang: 'shell', code: terminal, mark: [1, 2], note: 'Output reconstructed from the model; columns trimmed.' },
      { name: 'deployment.yaml', lang: 'yaml', code: yaml, mark: linesWith(yaml, 'strategy:', 'type: RollingUpdate', 'maxSurge', 'maxUnavailable', 'replicas:', 'readinessProbe'), note: 'Values follow the sliders. Percentages are also allowed: maxSurge rounds up, maxUnavailable rounds down.' },
    ],
  }
}

const BG_SVC = (color: 'blue' | 'green') => `apiVersion: v1
kind: Service
metadata:
  name: hello
spec:
  selector:
    app: hello
    version: ${color}       # flip this to switch all traffic at once
  ports:
    - name: http
      port: 80
      targetPort: http
`
const BG_STEPS = [
  { title: 'Blue is live', text: 'Deployment hello-blue (v1) runs with label version: blue; the Service selects it.', live: 'blue', green: 0 },
  { title: 'Deploy green alongside', text: 'Create Deployment hello-green (v2) at full size. It receives no production traffic yet: you pay for twice the capacity during the switch.', live: 'blue', green: 1 },
  { title: 'Test green privately', text: 'A second Service (e.g. hello-preview selecting version: green) lets you smoke-test v2 with real infrastructure.', live: 'blue', green: 2 },
  { title: 'Switch the selector', text: 'One API call changes the Service selector; kube-proxy rules update within seconds and all new connections go to green. Existing keep-alive connections finish on blue.', live: 'green', green: 2 },
  { title: 'Rollback = switch back', text: 'Keep blue running until you trust green. Rolling back is the same one-line selector change. Then delete hello-blue.', live: 'green', green: 2 },
] as const

function useBlueGreen() {
  const st = useStepper(BG_STEPS.length, 1600)
  const s = BG_STEPS[st.index]
  const box = (c: 'blue' | 'green', ver: string) => {
    const on = s.live === c
    const present = c === 'blue' || s.green > 0
    return (
      <NodeBox kind="workload" title={`hello-${c} · ${ver}`} sub={present ? '3 Pods Ready' : 'not created'} dim={!present} dashed={!present} active={on} status={on ? <Tag tone="ok" icon="⇄">live</Tag> : present ? <Tag tone="muted">idle</Tag> : undefined} />
    )
  }
  return {
    controls: <StepControls s={st} label="Blue/green steps" />,
    main: (
      <>
        <Narration title={s.title}>{s.text}</Narration>
        <div className="grid gap-2 @md:grid-cols-[10rem_minmax(0,1fr)] @md:items-center">
          <NodeBox kind="network" title="Service hello" sub={`version: ${s.live}`} />
          <div className="grid gap-1.5">{box('blue', 'v1 (1.4.2)')}{box('green', 'v2 (1.5.0)')}</div>
        </div>
      </>
    ),
    files: [
      { name: 'service.yaml', lang: 'yaml', code: BG_SVC(s.live), mark: [8] },
      { name: 'terminal', lang: 'shell', code: `$ kubectl apply -f hello-green.yaml\n$ kubectl rollout status deployment/hello-green\n$ kubectl patch service hello -p '{"spec":{"selector":{"app":"hello","version":"green"}}}'\n# rollback:\n$ kubectl patch service hello -p '{"spec":{"selector":{"app":"hello","version":"blue"}}}'`, mark: s.live === 'green' ? [3] : [1, 2] },
    ],
  }
}

const HTTPROUTE = (w: number) => `apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: hello
spec:
  parentRefs:
    - name: web-gateway
  rules:
    - backendRefs:
        - name: hello-stable
          port: 80
          weight: ${100 - w}
        - name: hello-canary
          port: 80
          weight: ${w}
`

function useCanary() {
  const [canary, setCanary] = useState(1)
  const [weight, setWeight] = useState(10)
  const stable = 9
  const share = Math.round((canary / (stable + canary)) * 1000) / 10
  return {
    controls: (
      <ControlBar>
        <Slider label="canary Pods (stable = 9)" min={0} max={9} value={canary} onChange={setCanary} />
        <Slider label="HTTPRoute canary weight" min={0} max={100} step={5} value={weight} onChange={setWeight} format={(v) => `${v}%`} />
      </ControlBar>
    ),
    main: (
      <>
        <Narration title="Canary: expose a small share of traffic to the new version">
          Both Deployments carry <code>app: hello</code>, so one Service selects all {stable + canary} Pods. Because kube-proxy spreads connections evenly at random across endpoints, the canary gets about <b>{share}%</b>. To change the share you must change Pod counts. A Gateway API HTTPRoute (or a service mesh) splits by explicit weight instead: <b>{weight}%</b> regardless of Pod counts.
        </Narration>
        <div className="space-y-1.5">
          {[['stable v1', stable, 100 - share], ['canary v2', canary, share]].map(([label, n, pct]) => (
            <div key={label as string} className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs">
              <span className="text-ink-2">{label} · {n} Pods</span>
              <div className="h-4 rounded bg-surface-2"><div className="h-4 rounded transition-[width] duration-300" style={{ width: `${pct}%`, background: label === 'canary v2' ? 'var(--e-req)' : 'var(--e-gor)' }} /></div>
              <span className="font-mono text-ink">{pct}%</span>
            </div>
          ))}
          <p className="text-xs text-ink-3">Shares by Pod count (Service only). Watch error rate and latency of the canary, then scale it up or delete it.</p>
        </div>
      </>
    ),
    files: [
      { name: 'httproute.yaml', lang: 'yaml', code: HTTPROUTE(weight), mark: [12, 15], note: 'Gateway API (gateway.networking.k8s.io/v1); needs a Gateway implementation installed in the cluster.' },
      { name: 'terminal', lang: 'shell', code: `$ kubectl scale deployment/hello-canary --replicas=${canary}\n$ kubectl get pods -l app=hello -L version`, mark: [1] },
    ],
  }
}

type Tab = 'rolling' | 'bluegreen' | 'canary'

export default function DeploymentRollout() {
  const [tab, setTab] = useState<Tab>('rolling')
  // All three tabs keep their state; only the selected one renders.
  const rolling = useRolling()
  const bg = useBlueGreen()
  const can = useCanary()
  const t = tab === 'rolling' ? rolling : tab === 'bluegreen' ? bg : can
  return (
    <Scenario
      title="Deployment rollouts: rolling, blue/green, canary"
      intro={<>Changing the image of a Deployment creates a new ReplicaSet and gradually moves Pods from old to new, limited by <code>maxSurge</code> (extra Pods allowed) and <code>maxUnavailable</code> (Pods allowed to be missing). Compare with blue/green and canary releases.</>}
      toolbar={<Seg hideLabel label="Strategy" value={tab} onChange={setTab} options={[{ value: 'rolling', label: 'RollingUpdate' }, { value: 'bluegreen', label: 'Blue/green' }, { value: 'canary', label: 'Canary' }]} />}
      controls={t.controls}
      main={t.main}
      side={<ConfigPanel key={tab} label="Manifests and commands" files={t.files} />}
      legend={<KindLegend kinds={[{ kind: 'workload', label: 'ReplicaSet / Pods' }, { kind: 'network', label: 'Service' }]} />}
      guide={[
        { try: 'RollingUpdate with the defaults (4 replicas, surge 1, unavailable 0): step through.', observe: 'One extra v2 Pod at a time; a v1 Pod is removed only after a v2 Pod is Ready. Available never drops below 4.', why: 'maxUnavailable: 0 means zero capacity loss; maxSurge: 1 bounds the extra resources needed.' },
        { try: 'Set maxSurge 0, maxUnavailable 2.', observe: 'Old Pods are removed first, two at a time; capacity dips to 2 during the rollout.', why: 'Useful when the cluster has no spare room for extra Pods. Both 0 is rejected: nothing could ever move.' },
        { try: 'Tick "v2 fails readiness" and step to the end, then click rollout undo.', observe: 'The rollout stops with v1 Pods still serving; the broken v2 Pods never receive traffic. Undo scales v1 back up and deletes v2.', why: 'Readiness is the rollout\'s safety gate. Kubernetes marks the rollout as failed after progressDeadlineSeconds but does not undo it; your CD pipeline or a human must.' },
        { try: 'Switch to Blue/green, then Canary.', observe: 'Blue/green switches all traffic in one selector change; a Service-based canary share follows Pod counts, an HTTPRoute follows weights.', why: 'Trade-offs: rolling is cheap, blue/green gives instant rollback at 2× cost, canary limits blast radius but needs good metrics.' },
      ]}
      assumptions={
        <ul>
          <li>Integer maxSurge/maxUnavailable; with percentages, maxSurge rounds up and maxUnavailable rounds down (default 25% each).</li>
          <li>The controller is modeled as repeated rounds of: scale up the new ReplicaSet, wait for readiness, scale down the old one. The real controller reacts to events and may interleave these; minReadySeconds is 0.</li>
          <li>Pods become Ready in one step; real readiness depends on image pull, start-up and probe periods.</li>
          <li>Canary share assumes kube-proxy picks endpoints uniformly at random per connection; long-lived connections and keep-alive skew real traffic.</li>
          <li>Blue/green here is hand-rolled with two Deployments and a Service selector; tools like Argo Rollouts automate both blue/green and canary.</li>
        </ul>
      }
      docs={[
        { label: 'Deployments (rolling update, rollback, progress deadline)', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/' },
        { label: 'Deployment API reference (strategy fields)', url: 'https://kubernetes.io/docs/reference/kubernetes-api/workload-resources/deployment-v1/' },
        { label: 'kubectl rollout undo', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_undo/' },
        { label: 'Gateway API: HTTP traffic splitting', url: 'https://gateway-api.sigs.k8s.io/guides/traffic-splitting/' },
      ]}
    />
  )
}
