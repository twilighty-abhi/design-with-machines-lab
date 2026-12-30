/**
 * Services — a stable virtual IP in front of changing Pods. Label selector →
 * EndpointSlice (ready / not-ready endpoints) → kube-proxy rules on every node.
 * ClusterIP / NodePort / LoadBalancer paths, relabeling Pods, and how kube-proxy
 * spreads connections (random in iptables/nftables mode, round robin by default
 * in the deprecated IPVS mode). Request choices use a seeded PRNG: deterministic.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Tag, Toggle, type Kind } from '../ui.tsx'
import { linesWith, serviceYaml } from '../snip.ts'

type SvcType = 'ClusterIP' | 'NodePort' | 'LoadBalancer'
type Mode = 'random' | 'rr'
interface Pod { name: string; ip: string; node: string; app: 'hello' | 'other'; ready: boolean }

const CLUSTER_IP = '10.96.12.34'
const LB_IP = '203.0.113.10'
const NODE_PORT = 30080
const INITIAL: Pod[] = [
  { name: 'hello-7d9c5-x2k4p', ip: '10.244.1.7', node: 'node-a', app: 'hello', ready: true },
  { name: 'hello-7d9c5-m9qzt', ip: '10.244.2.4', node: 'node-b', app: 'hello', ready: true },
  { name: 'hello-7d9c5-b7wfr', ip: '10.244.3.9', node: 'node-c', app: 'hello', ready: true },
  { name: 'debug-5f6d8-c4nnd', ip: '10.244.2.11', node: 'node-b', app: 'other', ready: true },
]

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function svcYaml(type: SvcType) {
  if (type === 'ClusterIP') return serviceYaml
  return serviceYaml.replace('type: ClusterIP', `type: ${type}`).replace('      targetPort: http', `      targetPort: http${type === 'NodePort' ? `\n      nodePort: ${NODE_PORT}          # default range 30000-32767` : ''}`)
}

function sliceYaml(pods: Pod[]) {
  const sel = pods.filter((p) => p.app === 'hello')
  const eps = sel.length
    ? sel.map((p) => `  - addresses:\n      - "${p.ip}"\n    conditions:\n      ready: ${p.ready}\n    nodeName: ${p.node}\n    targetRef:\n      kind: Pod\n      name: ${p.name}`).join('\n')
    : '  []'
  return `apiVersion: discovery.k8s.io/v1
kind: EndpointSlice
metadata:
  name: hello-8xk2p                 # generated
  labels:
    kubernetes.io/service-name: hello
addressType: IPv4
ports:
  - name: http
    protocol: TCP
    port: 8080
endpoints:${sel.length ? '\n' + eps : ' []'}
`
}

interface Hop { kind: Kind; title: string; sub: string; text: string }
function hops(type: SvcType, target: Pod | undefined): Hop[] {
  const pod: Hop = target
    ? { kind: 'workload', title: target.name.slice(-11), sub: `${target.ip}:8080 on ${target.node}`, text: `The packet arrives at the chosen Pod's IP and targetPort 8080 (the port named "http"). The Go server sees a normal TCP connection.` }
    : { kind: 'workload', title: 'no ready endpoint', sub: 'connection refused / times out', text: 'With no ready endpoints there is nothing to forward to; kube-proxy installs a reject rule, so clients typically see the connection refused.' }
  const rule: Hop = { kind: 'network', title: 'kube-proxy rules (node kernel)', sub: 'netfilter DNAT', text: 'kube-proxy is not in the data path. It watches Services and EndpointSlices and programs the node kernel (iptables or nftables rules). The kernel rewrites the destination (DNAT) to one ready endpoint.' }
  if (type === 'ClusterIP') {
    return [
      { kind: 'workload', title: 'frontend Pod', sub: 'inside the cluster', text: 'A client Pod connects to hello.default.svc.cluster.local:80. Cluster DNS answers with the ClusterIP.' },
      { kind: 'network', title: `ClusterIP ${CLUSTER_IP}:80`, sub: 'virtual: no process listens here', text: 'The ClusterIP is a virtual IP, reachable only from inside the cluster. Nothing listens on it; it exists only as a match in forwarding rules.' },
      rule,
      pod,
    ]
  }
  const np: Hop = { kind: 'network', title: `node-a:${NODE_PORT}`, sub: 'every node opens the NodePort', text: `Every node accepts traffic on port ${NODE_PORT}. With externalTrafficPolicy: Cluster (default) the Pod can be on another node; the packet is SNATed so the reply comes back through this node (the Pod sees the node's IP, not the client's).` }
  if (type === 'NodePort') {
    return [
      { kind: 'req', title: 'external client', sub: 'outside the cluster', text: `The client must know a node IP and the port ${NODE_PORT}. Fine for demos and on-prem, awkward for production (nodes come and go).` },
      np,
      rule,
      pod,
    ]
  }
  return [
    { kind: 'req', title: 'external client', sub: 'internet', text: `DNS for the app points at the load balancer address ${LB_IP}.` },
    { kind: 'network', title: `cloud LB ${LB_IP}:80`, sub: 'provisioned by the cloud controller', text: 'For type LoadBalancer, the cloud controller manager asks your cloud for a load balancer and writes its address to status.loadBalancer. The LB forwards to node ports (or directly to Pod IPs, depending on the cloud).' },
    np,
    rule,
    pod,
  ]
}

export default function Services() {
  const [type, setType] = useState<SvcType>('ClusterIP')
  const [mode, setMode] = useState<Mode>('random')
  const [pods, setPods] = useState<Pod[]>(INITIAL)
  const [batch, setBatch] = useState(0)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [rr, setRr] = useState(0)

  const eps = pods.filter((p) => p.app === 'hello' && p.ready)
  const send = (n: number) => {
    if (!eps.length) { setBatch((b) => b + 1); return }
    const rnd = mulberry32(1234 + batch)
    const c = { ...counts }
    let r = rr
    for (let i = 0; i < n; i++) {
      const p = mode === 'random' ? eps[Math.floor(rnd() * eps.length)] : eps[r++ % eps.length]
      c[p.name] = (c[p.name] ?? 0) + 1
    }
    setCounts(c)
    setRr(r)
    setBatch((b) => b + 1)
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  const target = useMemo(() => {
    if (!eps.length) return undefined
    return eps[Math.floor(mulberry32(99 + batch)() * eps.length)]
  }, [eps, batch])
  const path = hops(type, target)
  const st = useStepper(path.length, 1300)
  const hop = path[Math.min(st.index, path.length - 1)]

  const update = (name: string, patch: Partial<Pod>) => setPods((ps) => ps.map((p) => (p.name === name ? { ...p, ...patch } : p)))

  const yaml = svcYaml(type)
  const terminal = [
    '$ kubectl get service hello',
    'NAME    TYPE           CLUSTER-IP    EXTERNAL-IP    PORT(S)',
    `hello   ${type.padEnd(14)} ${CLUSTER_IP}   ${(type === 'LoadBalancer' ? LB_IP : '<none>').padEnd(14)} ${type === 'ClusterIP' ? '80/TCP' : `80:${NODE_PORT}/TCP`}`,
    '',
    '$ kubectl get endpointslices -l kubernetes.io/service-name=hello',
    'NAME          ADDRESSTYPE   PORTS   ENDPOINTS',
    `hello-8xk2p   IPv4          8080    ${pods.filter((p) => p.app === 'hello' && p.ready).map((p) => p.ip).join(',') || '<unset>'}`,
    '',
    '# move a Pod out of the Service by changing its label:',
    `$ kubectl label pod ${pods[0].name} app=other --overwrite`,
  ].join('\n')

  return (
    <Scenario
      packets
      title="Services: stable address, changing Pods"
      intro={<>Pods come and go with new IPs. A Service gives them one stable name and virtual IP. Its <b>label selector</b> decides which Pods are endpoints; kube-proxy on every node turns that list into kernel forwarding rules.</>}
      toolbar={<Seg hideLabel label="Service type" value={type} onChange={(v) => { setType(v); st.reset() }} options={[{ value: 'ClusterIP', label: 'ClusterIP' }, { value: 'NodePort', label: 'NodePort' }, { value: 'LoadBalancer', label: 'LoadBalancer' }]} />}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <StepControls s={st} label="Request path steps" />
            <Btn onClick={() => { setBatch((b) => b + 1); st.reset() }}>new connection</Btn>
          </ControlBar>
          <ControlBar>
            <Seg label="kube-proxy picks" value={mode} onChange={(m) => { setMode(m); setCounts({}); setRr(0) }} options={[{ value: 'random', label: 'iptables / nftables (random)' }, { value: 'rr', label: 'IPVS (round robin)' }]} />
            <Btn variant="primary" onClick={() => send(30)}>send 30 connections</Btn>
            <Btn onClick={() => { setCounts({}); setRr(0) }} disabled={!total}>clear</Btn>
          </ControlBar>
        </div>
      }
      main={
        <>
          <Narration title={`${st.index + 1}. ${hop.title}`}>{hop.text}</Narration>
          <ol className="flex flex-wrap items-stretch gap-1.5" aria-label="Request path">
            {path.map((h, i) => (
              <li key={i} className="flex min-w-0 items-center gap-1.5">
                <NodeBox kind={h.kind} title={h.title} sub={h.sub} active={i === st.index} dim={i > st.index} className="max-w-[13rem]" />
                {i < path.length - 1 && <span aria-hidden className="text-ink-3">→</span>}
              </li>
            ))}
          </ol>
          <Region label={<>selector app=hello → EndpointSlice ({eps.length} ready)</>} tone="config">
            <ul className="grid gap-1.5 @xl:grid-cols-2" aria-label="Pods">
              {pods.map((p) => {
                const selected = p.app === 'hello'
                const share = total ? Math.round(((counts[p.name] ?? 0) / total) * 100) : 0
                return (
                  <li key={p.name}>
                    <NodeBox
                      kind="workload"
                      title={p.name}
                      sub={`${p.ip} · ${p.node} · app=${p.app}`}
                      active={target?.name === p.name && st.index === path.length - 1}
                      dim={!selected}
                      dashed={!p.ready}
                      status={!selected ? <Tag tone="muted" icon="∅">not selected</Tag> : p.ready ? <Tag tone="ok">endpoint ready</Tag> : <Tag tone="warn" icon="◌">ready: false</Tag>}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Btn className="min-h-6 px-1.5 py-0 text-xs" onClick={() => update(p.name, { app: p.app === 'hello' ? 'other' : 'hello' })}>label app={p.app === 'hello' ? 'other' : 'hello'}</Btn>
                        <Toggle label="Ready" checked={p.ready} onChange={(v) => update(p.name, { ready: v })} />
                        {total > 0 && <span className="font-mono text-ink-2">{counts[p.name] ?? 0} conns ({share}%)</span>}
                      </div>
                      {total > 0 && (
                        <div className="mt-1 h-1.5 rounded bg-surface-2" aria-hidden>
                          <div className="h-1.5 rounded transition-[width] duration-300" style={{ width: `${share}%`, background: 'var(--e-gor)' }} />
                        </div>
                      )}
                    </NodeBox>
                  </li>
                )
              })}
            </ul>
          </Region>
          {total > 0 && <p className="text-xs text-ink-2">{total} connections. {mode === 'random' ? 'Random choice: roughly even, never exactly even.' : 'Round robin: exactly even across ready endpoints.'} Only ready endpoints receive traffic.</p>}
          {!eps.length && <p className="text-xs text-err">✕ No ready endpoints: connections to the Service fail.</p>}
        </>
      }
      side={
        <ConfigPanel
          label="Service, EndpointSlice and commands"
          files={[
            { name: 'service.yaml', lang: 'yaml', code: yaml, mark: linesWith(yaml, 'type:', 'app: hello', 'targetPort', 'nodePort'), note: type === 'LoadBalancer' ? 'type LoadBalancer also allocates a NodePort by default (allocateLoadBalancerNodePorts).' : 'targetPort refers to the container port named "http" (8080).' },
            { name: 'endpointslice.yaml', lang: 'yaml', code: sliceYaml(pods), mark: linesWith(sliceYaml(pods), 'ready:'), note: 'Maintained by the EndpointSlice controller from the selector; never edited by hand. Live from the model.' },
            { name: 'terminal', lang: 'shell', code: terminal, mark: [1, 5] },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'external client' }, { kind: 'network', label: 'Service / node port / rules' }, { kind: 'workload', label: 'Pod' }, { kind: 'config', label: 'selector / EndpointSlice' }]} />}
      guide={[
        { try: 'Step through the ClusterIP path, then switch to NodePort and LoadBalancer.', observe: 'Each type adds an outer entry point but ends in the same kube-proxy rules and the same endpoints.', why: 'NodePort builds on ClusterIP; LoadBalancer builds on NodePort. Inside the cluster you always use the ClusterIP/DNS name.' },
        { try: 'Click "label app=other" on a hello Pod.', observe: 'It disappears from the EndpointSlice immediately, although it keeps running. Relabeling debug to app=hello adds it.', why: 'Membership is purely the label selector, evaluated continuously. Handy for pulling a Pod out of rotation to debug it.' },
        { try: 'Untick Ready on one Pod and send 30 connections.', observe: 'The endpoint stays listed with ready: false and receives 0 connections.', why: 'Readiness gates traffic without deleting the endpoint, so it can come back quickly.' },
        { try: 'Send connections in random mode, then IPVS mode.', observe: 'Random gives an uneven split; round robin an exact one.', why: 'iptables and nftables modes pick a backend at random per connection. IPVS supports schedulers like round robin but is deprecated since Kubernetes v1.35.' },
      ]}
      assumptions={
        <ul>
          <li>Load is spread per <i>connection</i>, not per request. An HTTP/2 or keep-alive client reuses one connection, so all its requests hit one Pod.</li>
          <li>The client side of the path is simplified: DNS lookup, conntrack and SNAT details are summarized in the narration.</li>
          <li>LoadBalancer behavior depends on the cloud: some LBs target node ports, others route straight to Pod IPs.</li>
          <li>IP addresses are illustrative (Pod CIDR 10.244.0.0/16, Service CIDR 10.96.0.0/12, LB from the documentation range 203.0.113.0/24).</li>
          <li>The ready flag is toggled by hand here; in a cluster it comes from the readiness probe (see the Pods scenario).</li>
        </ul>
      }
      docs={[
        { label: 'Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/' },
        { label: 'EndpointSlices', url: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/' },
        { label: 'Virtual IPs and service proxies (kube-proxy modes)', url: 'https://kubernetes.io/docs/reference/networking/virtual-ips/' },
        { label: 'kube-proxy reference', url: 'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-proxy/' },
      ]}
    />
  )
}
