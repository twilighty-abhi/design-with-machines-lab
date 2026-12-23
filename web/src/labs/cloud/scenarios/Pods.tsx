/**
 * Pods — one Pod with two init containers, a native sidecar (init container
 * with restartPolicy: Always), the app container, a shared emptyDir volume and
 * a shared network namespace. A 5-second tick simulation of the kubelet's
 * startup / readiness / liveness probes and what each failure does:
 * readiness → removed from EndpointSlice (no restart); liveness → restart.
 */
import { useEffect, useReducer, useState } from 'react'
import { Btn, ConfigPanel, ControlBar, EventLog, KindLegend, Narration, NodeBox, Region, Scenario, Slider, Tag, Toggle, cx, type Tone } from '../ui.tsx'
import { goMain, linesWith } from '../snip.ts'

const POD_YAML = `apiVersion: v1
kind: Pod
metadata:
  name: hello
  labels:
    app: hello
spec:
  volumes:
    - name: logs
      emptyDir: {}
  initContainers:
    - name: wait-for-db
      image: busybox:1.37
      command: ["sh", "-c", "until nslookup db.default.svc.cluster.local; do sleep 2; done"]
    - name: migrate
      image: ghcr.io/example/hello-migrate:1.4.2
      args: ["up"]
    - name: log-shipper            # native sidecar: init container that keeps running
      image: busybox:1.37
      restartPolicy: Always
      command: ["sh", "-c", "tail -F /var/log/hello/app.log"]
      volumeMounts:
        - name: logs
          mountPath: /var/log/hello
          readOnly: true
  containers:
    - name: hello
      image: ghcr.io/example/hello:1.4.2
      ports:
        - name: http
          containerPort: 8080
      volumeMounts:
        - name: logs
          mountPath: /var/log/hello
      startupProbe:                # gates the other probes until the app has started
        httpGet:
          path: /healthz
          port: http
        periodSeconds: 5
        failureThreshold: 12       # allows up to 60s to start
      readinessProbe:              # failing: removed from Service endpoints
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        failureThreshold: 3
      livenessProbe:               # failing: container is restarted
        httpGet:
          path: /healthz
          port: http
        periodSeconds: 10
        failureThreshold: 3
`

const IP = '10.244.1.7'
type Focus = 'init' | 'startup' | 'readiness' | 'liveness' | 'none'

interface W {
  t: number
  stage: 0 | 1 | 2 // 0 wait-for-db, 1 migrate, 2 init done
  stageStart: number
  migrateFails: boolean
  initRestarts: number
  initErrorUntil: number | null
  appStart: number | null
  started: boolean
  startupFails: number
  readyFails: number
  liveFails: number
  ready: boolean
  restarts: number
  readyBroken: boolean
  hung: boolean
  startDelay: number
  log: { text: string; tone?: Tone; t?: string }[]
  events: string[]
  focus: Focus
  title: string
  why: string
}

type A =
  | { t: 'tick' }
  | { t: 'reset' }
  | { t: 'migrateFails'; on: boolean }
  | { t: 'readyBroken'; on: boolean }
  | { t: 'hung'; on: boolean }
  | { t: 'startDelay'; v: number }

function fresh(prev?: W): W {
  return {
    t: 0, stage: 0, stageStart: 0, migrateFails: prev?.migrateFails ?? false, initRestarts: 0, initErrorUntil: null,
    appStart: null, started: false, startupFails: 0, readyFails: 0, liveFails: 0, ready: false, restarts: 0,
    readyBroken: prev?.readyBroken ?? false, hung: false, startDelay: prev?.startDelay ?? 15,
    log: [{ t: '0s', text: 'Pod scheduled to node-a; kubelet creates the sandbox (one network namespace, IP ' + IP + ')' }, { t: '0s', text: 'init container wait-for-db started' }],
    events: ['Normal   Scheduled  Successfully assigned default/hello to node-a', 'Normal   Started    Started container wait-for-db'],
    focus: 'init', title: 'Init containers run first, one at a time', why: 'Each init container must exit 0 before the next starts. App containers do not start until all of them have.',
  }
}

const fmt = (t: number) => `${t}s`

function reduce(s: W, a: A): W {
  if (a.t === 'reset') return fresh(s)
  if (a.t === 'migrateFails') return { ...s, migrateFails: a.on }
  if (a.t === 'startDelay') return { ...s, startDelay: a.v }
  if (a.t === 'readyBroken') return { ...s, readyBroken: a.on, log: [...s.log, { t: fmt(s.t), text: a.on ? 'database outage: /readyz now returns 503' : 'database back: /readyz returns 200', tone: a.on ? 'warn' : 'ok' }] }
  if (a.t === 'hung') return { ...s, hung: a.on, log: [...s.log, { t: fmt(s.t), text: a.on ? 'app deadlocked: /healthz and /readyz stop answering' : 'deadlock cleared', tone: a.on ? 'warn' : 'ok' }] }

  const w: W = { ...s, t: s.t + 5, log: [...s.log], events: [...s.events], focus: 'none' }
  const t = w.t
  const log = (text: string, tone?: Tone) => w.log.push({ t: fmt(t), text, tone })
  const ev = (e: string) => w.events.push(e)
  const say = (focus: Focus, title: string, why: string) => { w.focus = focus; w.title = title; w.why = why }

  if (w.stage < 2) {
    if (w.initErrorUntil !== null) {
      if (t < w.initErrorUntil) {
        say('init', 'Init:CrashLoopBackOff', `migrate keeps failing. The kubelet retries it with exponential back-off (10s, 20s, 40s … capped at 5 minutes). The app container never starts. Untick "migrate fails" to let it succeed.`)
        return w
      }
      w.initErrorUntil = null
      w.stageStart = t
      log('init container migrate restarted')
      ev('Normal   Started    Started container migrate')
      return w
    }
    if (w.stage === 0 && t >= 10) {
      w.stage = 1
      w.stageStart = t
      log('wait-for-db exited 0 (db resolved)', 'ok')
      log('init container migrate started')
      ev('Normal   Started    Started container migrate')
      say('init', 'wait-for-db done → migrate', 'Init containers are ideal for one-off preconditions: wait for a dependency, run schema migrations, fetch config.')
      return w
    }
    if (w.stage === 1 && t - w.stageStart >= 5) {
      if (w.migrateFails) {
        w.initRestarts++
        const back = Math.min(10 * 2 ** (w.initRestarts - 1), 300)
        w.initErrorUntil = t + back
        log(`migrate exited 1; back-off ${back}s before restart #${w.initRestarts}`, 'err')
        ev('Warning  BackOff    Back-off restarting failed container migrate')
        say('init', 'Init container failed', 'With restartPolicy Always (the default for Pods managed by a Deployment), a failed init container is retried with back-off. The Pod stays in Init status.')
        return w
      }
      w.stage = 2
      w.appStart = t
      log('migrate exited 0', 'ok')
      log('sidecar log-shipper started (keeps running)')
      log('container hello started; startup probe begins', 'ok')
      ev('Normal   Started    Started container log-shipper')
      ev('Normal   Started    Started container hello')
      say('startup', 'Sidecar and app start', 'The native sidecar (an init container with restartPolicy: Always) starts before the app and runs for the Pod\'s lifetime. Liveness and readiness probes are disabled until the startup probe succeeds.')
      return w
    }
    say('init', w.stage === 0 ? 'wait-for-db running' : 'migrate running', 'Init containers run sequentially to completion.')
    return w
  }

  // app running
  const el = t - (w.appStart ?? t)
  const healthy = !w.hung && el >= w.startDelay
  const restart = (why: string) => {
    w.restarts++
    w.appStart = t
    w.started = false
    w.ready = false
    w.hung = false
    w.startupFails = w.readyFails = w.liveFails = 0
    log(`container hello killed and restarted (restartCount=${w.restarts})`, 'err')
    ev(`Normal   Killing    Container hello ${why}, will be restarted`)
  }

  if (!w.started) {
    if (el > 0 && el % 5 === 0) {
      if (healthy) {
        w.started = true
        log('startup probe passed: readiness and liveness probes enabled', 'ok')
        say('startup', 'Started', 'The startup probe has done its job; from now on readiness and liveness run.')
      } else {
        w.startupFails++
        ev(`Warning  Unhealthy  Startup probe failed: Get "http://${IP}:8080/healthz": dial tcp ${IP}:8080: connect: connection refused`)
        if (w.startupFails >= 12) {
          restart('failed startup probe')
          say('startup', 'Startup probe exhausted (12 × 5s)', `The app needs ${w.startDelay}s but the probe allows 60s. The kubelet kills and restarts it, which will happen again and again: raise failureThreshold or speed up startup.`)
        } else say('startup', `Startup probe failing (${w.startupFails}/12)`, 'Failing a startup probe before the threshold is fine: it just means "still starting". Liveness cannot kill a slow-starting app during this time.')
      }
    }
    return w
  }

  if (el % 5 === 0) {
    const ok = healthy && !w.readyBroken
    if (ok) {
      w.readyFails = 0
      if (!w.ready) {
        w.ready = true
        log('readiness passed → Ready; endpoint ready=true in EndpointSlice', 'ok')
        say('readiness', 'Ready: receiving traffic', 'The kubelet sets the Ready condition; the EndpointSlice controller marks the endpoint ready and kube-proxy starts sending Service traffic here.')
      }
    } else {
      w.readyFails++
      ev(w.hung ? `Warning  Unhealthy  Readiness probe failed: Get "http://${IP}:8080/readyz": context deadline exceeded (Client.Timeout exceeded while awaiting headers)` : 'Warning  Unhealthy  Readiness probe failed: HTTP probe failed with statuscode: 503')
      if (w.ready && w.readyFails >= 3) {
        w.ready = false
        log('readiness failed 3× → NotReady; endpoint ready=false (no traffic). Not restarted.', 'warn')
        say('readiness', 'NotReady: removed from load balancing', 'Readiness failures never restart a container. The Pod keeps running, it just stops receiving Service traffic until /readyz passes again.')
      } else if (w.ready) say('readiness', `Readiness failing (${w.readyFails}/3)`, 'One failure is not enough: failureThreshold avoids flapping on a single slow response.')
    }
  }
  if (el % 10 === 0) {
    if (!w.hung) w.liveFails = 0
    else {
      w.liveFails++
      ev(`Warning  Unhealthy  Liveness probe failed: Get "http://${IP}:8080/healthz": context deadline exceeded (Client.Timeout exceeded while awaiting headers)`)
      if (w.liveFails >= 3) {
        restart('failed liveness probe')
        say('liveness', 'Liveness failed 3× → restart', 'A deadlocked process cannot recover on its own, so the kubelet kills the container (SIGTERM, then SIGKILL after the grace period) and starts it again. The Pod, its IP and its volumes stay.')
      } else say('liveness', `Liveness failing (${w.liveFails}/3)`, 'The kubelet waits for failureThreshold consecutive failures before acting.')
    }
  }
  return w
}

function status(w: W): string {
  if (w.stage < 2) return w.initErrorUntil !== null ? (w.initRestarts > 1 ? 'Init:CrashLoopBackOff' : 'Init:Error') : `Init:${w.stage}/3`
  return 'Running'
}

const probeTag = (label: string, state: 'off' | 'pass' | 'fail', n?: string) =>
  state === 'off' ? <Tag tone="muted" icon="–">{label}: not running</Tag> : state === 'pass' ? <Tag tone="ok">{label}</Tag> : <Tag tone="err">{label} {n}</Tag>

export default function Pods() {
  const [s, dispatch] = useReducer(reduce, undefined, () => fresh())
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => dispatch({ t: 'tick' }), 900)
    return () => window.clearInterval(id)
  }, [playing])
  useEffect(() => { if (s.t >= 600) setPlaying(false) }, [s.t])

  const app = s.stage === 2
  const readyCount = (app ? 1 : 0) + (app && s.ready ? 1 : 0)
  const initState = (i: 0 | 1) =>
    s.stage > i ? <Tag tone="ok">Completed</Tag> : s.stage === i ? (i === 1 && s.initErrorUntil !== null ? <Tag tone="err">Error · back-off</Tag> : <Tag tone="info" icon="▶">Running</Tag>) : <Tag tone="muted">Waiting</Tag>

  const yamlMarks =
    s.focus === 'startup' ? linesWith(POD_YAML, 'startupProbe', 'failureThreshold: 12') :
    s.focus === 'readiness' ? linesWith(POD_YAML, 'readinessProbe', '/readyz') :
    s.focus === 'liveness' ? linesWith(POD_YAML, 'livenessProbe', 'periodSeconds: 10') :
    s.focus === 'init' ? linesWith(POD_YAML, 'initContainers', '- name: wait-for-db', '- name: migrate') : []

  const terminal = [
    '$ kubectl get pod hello',
    'NAME    READY   STATUS                  RESTARTS   AGE',
    `hello   ${readyCount}/2     ${status(s).padEnd(23)} ${String(s.restarts).padEnd(10)} ${s.t}s`,
    '',
    '$ kubectl get endpointslices -l kubernetes.io/service-name=hello -o yaml | grep -A2 conditions',
    app ? `    conditions:\n      ready: ${s.ready}` : '    (no endpoints yet: Pod not running)',
    '',
    '$ kubectl describe pod hello   # Events (latest last)',
    ...s.events.slice(-6).map((e) => '  ' + e),
  ].join('\n')

  return (
    <Scenario
      title="Pods: containers, init containers and probes"
      intro={<>A Pod is the unit Kubernetes schedules: one or more containers that share a network namespace (one IP, <code>localhost</code> between them) and volumes. Advance time in 5-second ticks and break things to see what the kubelet's probes do.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Btn variant="primary" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚ Pause' : '▶ Play'}</Btn>
            <Btn onClick={() => dispatch({ t: 'tick' })}>+5s</Btn>
            <Btn onClick={() => { setPlaying(false); dispatch({ t: 'reset' }) }}>⟲ Restart Pod</Btn>
            <span className="font-mono text-xs text-ink-3" aria-live="off">t = {s.t}s</span>
          </ControlBar>
          <ControlBar>
            <Toggle label="migrate fails" checked={s.migrateFails} onChange={(on) => dispatch({ t: 'migrateFails', on })} />
            <Toggle label={<>database down (<code className="font-mono text-xs">/readyz</code> → 503)</>} checked={s.readyBroken} onChange={(on) => dispatch({ t: 'readyBroken', on })} />
            <Toggle label="app deadlocks (probes time out)" checked={s.hung} onChange={(on) => dispatch({ t: 'hung', on })} />
            <Slider label="app start-up time" min={0} max={90} step={5} value={s.startDelay} onChange={(v) => dispatch({ t: 'startDelay', v })} format={(v) => `${v}s`} />
          </ControlBar>
        </div>
      }
      main={
        <>
          <Narration title={s.title}>{s.why}</Narration>
          <div className="grid gap-2 @lg:grid-cols-[minmax(0,1fr)_11rem]">
            <Region label={<>Pod hello · IP {IP} · status {status(s)}</>} tone="workload">
              <div className="space-y-2">
                <div>
                  <div className="mb-1 text-[11px] font-medium text-ink-3">initContainers (in order)</div>
                  <ol className="grid gap-1 @2xl:grid-cols-3">
                    <li><NodeBox kind="workload" title="1 · wait-for-db" sub="nslookup until it resolves" status={initState(0)} active={s.focus === 'init' && s.stage === 0} dashed /></li>
                    <li><NodeBox kind="workload" title="2 · migrate" sub="schema migrations" status={initState(1)} active={s.focus === 'init' && s.stage === 1} dashed /></li>
                    <li><NodeBox kind="workload" title="3 · log-shipper" sub="sidecar · restartPolicy: Always" status={app ? <Tag tone="ok" icon="●">Running</Tag> : <Tag tone="muted">Waiting</Tag>} /></li>
                  </ol>
                </div>
                <NodeBox
                  kind="workload"
                  title="hello (app container) :8080"
                  sub={app ? `started ${s.t - (s.appStart ?? 0)}s ago · restartCount ${s.restarts}${s.hung ? ' · deadlocked' : ''}` : 'waiting for init containers'}
                  status={app ? (s.ready ? <Tag tone="ok">Ready</Tag> : <Tag tone="warn" icon="◌">NotReady</Tag>) : <Tag tone="muted">Waiting</Tag>}
                  active={app && s.focus !== 'init' && s.focus !== 'none'}
                  dashed={!app}
                >
                  <div className="flex flex-wrap gap-1">
                    {probeTag('startup', !app ? 'off' : s.started ? 'pass' : s.startupFails ? 'fail' : 'off', `failed ${s.startupFails}/12`)}
                    {probeTag('readiness', !app || !s.started ? 'off' : s.readyFails ? 'fail' : 'pass', `failed ${s.readyFails}×`)}
                    {probeTag('liveness', !app || !s.started ? 'off' : s.liveFails ? 'fail' : 'pass', `failed ${s.liveFails}/3`)}
                  </div>
                </NodeBox>
                <div className="grid gap-1 text-xs text-ink-2 @md:grid-cols-2">
                  <NodeBox kind="state" title="volume logs (emptyDir)" sub="hello writes /var/log/hello · log-shipper reads it" />
                  <NodeBox kind="network" title="shared network namespace" sub={`one IP ${IP}; sidecar can call localhost:8080`} />
                </div>
              </div>
            </Region>
            <div className="space-y-1.5">
              <NodeBox kind="network" title="Service hello" sub="selector app=hello" />
              <div className="text-center text-xs text-ink-3" aria-hidden>↓</div>
              <NodeBox kind="config" title="EndpointSlice" sub={app ? `${IP}:8080` : 'no endpoint yet'} status={app ? (s.ready ? <Tag tone="ok">ready</Tag> : <Tag tone="err">not ready</Tag>) : undefined} />
              <p className={cx('rounded border px-2 py-1 text-xs', app && s.ready ? 'border-ok/40 text-ok' : 'border-line text-ink-3')}>
                {app && s.ready ? '✓ Service traffic reaches this Pod' : '✕ kube-proxy sends no Service traffic here'}
              </p>
            </div>
          </div>
          <EventLog events={s.log} label="Timeline" max={6} />
        </>
      }
      side={
        <ConfigPanel
          label="Pod manifest, terminal and Go handlers"
          files={[
            { name: 'pod.yaml', lang: 'yaml', code: POD_YAML, mark: yamlMarks, note: 'Usually this would be the Pod template of a Deployment; a bare Pod keeps the example short.' },
            { name: 'terminal', lang: 'shell', code: terminal, mark: [3], note: 'Output reconstructed from the model.' },
            { name: 'main.go', lang: 'go', code: goMain, mark: linesWith(goMain, '"GET /healthz"', '"GET /readyz"', 'ready.Load()', 'ready.Store('), note: 'The probes hit these handlers. /readyz flips to 503 during shutdown so traffic drains first.' },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'workload', label: 'container' }, { kind: 'state', label: 'volume' }, { kind: 'network', label: 'network / Service' }, { kind: 'config', label: 'EndpointSlice' }]} />}
      guide={[
        { try: 'Press +5s repeatedly from the start.', observe: 'wait-for-db, then migrate complete in order; only then do the sidecar and app start. READY goes 0/2 → 1/2 → 2/2.', why: 'Init containers express ordering inside a Pod; the startup probe then protects the slow start.' },
        { try: 'Once Ready, tick "database down".', observe: 'After 3 failed readiness probes the endpoint turns ready=false. restartCount does not change. Untick it and the Pod is Ready again.', why: 'Restarting would not fix a down database. Readiness only takes the Pod out of load balancing.' },
        { try: 'Now tick "app deadlocks".', observe: 'Readiness fails (no traffic) and, after 3 liveness failures, the container restarts and the deadlock is gone.', why: 'Liveness is for states only a restart fixes. Keep /healthz cheap and independent of dependencies, or one DB outage restarts every Pod.' },
        { try: 'Set start-up time to 90s and restart the Pod.', observe: 'The startup probe fails 12 times (60s) and the container is killed before it ever starts: a restart loop.', why: 'failureThreshold × periodSeconds of the startup probe must exceed the worst-case start time.' },
        { try: 'Tick "migrate fails" and restart the Pod.', observe: 'Init:Error, then Init:CrashLoopBackOff with growing back-off; the app never starts.', why: 'A failing init container blocks the whole Pod, which is exactly what you want for a failed migration.' },
      ]}
      assumptions={
        <ul>
          <li>Time advances in 5s ticks; probes fire exactly every periodSeconds from container start (initialDelaySeconds 0). The kubelet adds jitter in reality.</li>
          <li>Probe timeouts use the default timeoutSeconds: 1. A deadlocked app fails both /healthz and /readyz.</li>
          <li>A restarted container is healthy again (the deadlock was in memory). Repeated restarts would get CrashLoopBackOff delays (10s doubling to 5 min), not modeled for the app container.</li>
          <li>The sidecar is a native sidecar (stable since Kubernetes v1.33): an init container with <code>restartPolicy: Always</code>. The hello app is assumed to also write logs to the shared file; the sample <code>main.go</code> logs to stderr.</li>
          <li>Pod status strings mimic kubectl; the EndpointSlice is maintained by the control plane, not the kubelet.</li>
        </ul>
      }
      docs={[
        { label: 'Pods', url: 'https://kubernetes.io/docs/concepts/workloads/pods/' },
        { label: 'Init containers', url: 'https://kubernetes.io/docs/concepts/workloads/pods/init-containers/' },
        { label: 'Sidecar containers', url: 'https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/' },
        { label: 'Configure liveness, readiness and startup probes', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/' },
        { label: 'Pod lifecycle: container probes', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#container-probes' },
        { label: 'EndpointSlices', url: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/' },
      ]}
    />
  )
}
