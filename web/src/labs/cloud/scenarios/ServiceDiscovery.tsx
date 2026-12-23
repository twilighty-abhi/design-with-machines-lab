/**
 * Service discovery — how a Pod finds another service: cluster DNS
 * (<svc>.<ns>.svc.cluster.local, search domains and ndots:5), environment
 * variables (only for Services that existed before the Pod), headless Services
 * (A records per Pod), and client-side vs server-side discovery.
 * DNS answers are computed from a small fixed cluster; deterministic.
 */
import { useState, type ReactNode } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, SeqDiagram, Tag, Toggle, cx, type ConfigFile, type SeqMsg } from '../ui.tsx'

const NS = 'shop'
const SEARCH = [`${NS}.svc.cluster.local`, 'svc.cluster.local', 'cluster.local']
const RESOLV = `search ${SEARCH.join(' ')}\nnameserver 10.96.0.10\noptions ndots:5`
const DB_PODS = [
  { name: 'db-0', ip: '10.244.1.20' },
  { name: 'db-1', ip: '10.244.2.21' },
  { name: 'db-2', ip: '10.244.3.22' },
]
const SERVICES: Record<string, string> = {
  'hello.shop.svc.cluster.local': '10.96.40.11',
  'hello.payments.svc.cluster.local': '10.96.7.200',
  'cache.shop.svc.cluster.local': '10.96.88.3',
}

function lookup(fqdn: string, dbReady: boolean[]): { answer: string[]; who: string } {
  const n = fqdn.replace(/\.$/, '')
  if (SERVICES[n]) return { answer: [SERVICES[n]], who: 'CoreDNS (ClusterIP Service)' }
  if (n === 'db.shop.svc.cluster.local') return { answer: DB_PODS.filter((_, i) => dbReady[i]).map((p) => p.ip), who: 'CoreDNS (headless: ready Pod IPs)' }
  const pod = DB_PODS.find((p) => n === `${p.name}.db.shop.svc.cluster.local`)
  if (pod) return { answer: [pod.ip], who: 'CoreDNS (StatefulSet Pod via headless Service)' }
  if (n.endsWith('cluster.local')) return { answer: [], who: 'CoreDNS: NXDOMAIN' }
  if (n === 'api.github.com') return { answer: ['192.0.2.50'], who: 'CoreDNS → upstream resolver' }
  return { answer: [], who: 'CoreDNS → upstream: NXDOMAIN' }
}

function candidates(name: string): string[] {
  if (name.endsWith('.')) return [name]
  const dots = (name.match(/\./g) ?? []).length
  const viaSearch = SEARCH.map((s) => `${name}.${s}`)
  return dots >= 5 ? [name, ...viaSearch] : [...viaSearch, name]
}

const NAMES = ['hello', 'hello.payments', 'hello.payments.svc.cluster.local', 'hello.payments.svc.cluster.local.', 'db', 'db-0.db', 'api.github.com']

interface TabOut { controls: ReactNode; main: ReactNode; files: ConfigFile[] }

function useDnsTab(): TabOut {
  const [name, setName] = useState('hello')
  const [draft, setDraft] = useState('hello')
  const tries = candidates(name.trim() || 'hello')
  const results = tries.map((q) => ({ q, ...lookup(q, [true, true, true]) }))
  const firstHit = results.findIndex((r) => r.answer.length > 0)
  const shown = firstHit >= 0 ? results.slice(0, firstHit + 1) : results
  const st = useStepper(shown.length, 1100)
  const go = (n: string) => { setName(n); setDraft(n); st.reset() }
  const cur = shown[Math.min(st.index, shown.length - 1)]
  const dots = (name.match(/\./g) ?? []).length
  return {
    controls: (
      <div className="space-y-2">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(draft.trim()) }}>
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink-3">
            name looked up by a Pod in namespace <code className="font-mono">{NS}</code>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} className="min-w-40 flex-1 rounded-md border border-line bg-surface px-2 py-1 font-mono text-sm text-ink" />
          </label>
          <Btn variant="primary" onClick={() => go(draft.trim())}>Resolve</Btn>
        </form>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Example names">
          {NAMES.map((n) => <Btn key={n} pressed={n === name} onClick={() => go(n)} className="min-h-6 px-1.5 py-0 font-mono text-[11px]">{n}</Btn>)}
        </div>
        <StepControls s={st} label="DNS query steps" />
      </div>
    ),
    main: (
      <>
        <Narration title={`Query ${st.index + 1} of ${shown.length}: ${cur.q}`} tone={cur.answer.length ? 'ok' : undefined}>
          {name.endsWith('.')
            ? 'A trailing dot makes the name fully qualified: the search list is skipped and exactly one query is sent.'
            : dots >= 5
              ? `"${name}" has ${dots} dots (≥ ndots 5), so it is tried as-is first, then with each search domain.`
              : `"${name}" has ${dots} dot(s), fewer than ndots:5, so the resolver appends each search domain in order before trying the name as-is.`}{' '}
          {cur.answer.length ? <>Answer from {cur.who}: <code>{cur.answer.join(', ')}</code>.</> : <>{cur.who}; try the next candidate.</>}
        </Narration>
        <ol className="space-y-1" aria-label="Queries sent">
          {results.map((r, i) => {
            const sent = i <= st.index && i < shown.length
            return (
              <li key={r.q} className={cx('flex flex-wrap items-center gap-2 rounded-md border px-2 py-1 font-mono text-xs', i === st.index ? 'border-accent bg-accent-soft/50' : 'border-line', !sent && 'opacity-40')}>
                <span className="text-ink-3">{i + 1}.</span>
                <span className="text-ink">A? {r.q}{r.q.endsWith('.') ? '' : '.'}</span>
                {sent ? (r.answer.length ? <Tag tone="ok">{r.answer.join(', ')}</Tag> : <Tag tone="err">NXDOMAIN</Tag>) : <Tag tone="muted">{i < shown.length ? 'pending' : 'not needed'}</Tag>}
              </li>
            )
          })}
        </ol>
        {firstHit < 0 && <p className="text-xs text-err">✕ Every candidate failed: the lookup returns "no such host".</p>}
      </>
    ),
    files: [
      { name: '/etc/resolv.conf', lang: 'text', code: RESOLV, mark: [1, 3], note: 'Written into every Pod by the kubelet (dnsPolicy: ClusterFirst). 10.96.0.10 is the ClusterIP of the cluster DNS Service (CoreDNS).' },
      { name: 'terminal', lang: 'shell', code: `# dnsutils Pod from the Kubernetes DNS debugging guide, created in namespace ${NS}\n$ kubectl exec -i -t dnsutils -n ${NS} -- cat /etc/resolv.conf\n$ kubectl exec -i -t dnsutils -n ${NS} -- nslookup ${name}\n# answer: ${firstHit >= 0 ? results[firstHit].answer.join(', ') : 'NXDOMAIN'}`, mark: [3] },
    ],
  }
}

function useEnvTab(): TabOut {
  const [cacheFirst, setCacheFirst] = useState(false)
  const [restarted, setRestarted] = useState(false)
  const has = cacheFirst || restarted
  const vars = (svc: string, ip: string, port: number) => [
    `${svc}_SERVICE_HOST=${ip}`,
    `${svc}_SERVICE_PORT=${port}`,
    `${svc}_PORT=tcp://${ip}:${port}`,
    `${svc}_PORT_${port}_TCP=tcp://${ip}:${port}`,
    `${svc}_PORT_${port}_TCP_PROTO=tcp`,
    `${svc}_PORT_${port}_TCP_PORT=${port}`,
    `${svc}_PORT_${port}_TCP_ADDR=${ip}`,
  ]
  const env = [...vars('HELLO', '10.96.40.11', 80), ...(has ? vars('CACHE', '10.96.88.3', 6379) : [])]
  const timeline = cacheFirst
    ? ['Service hello created', 'Service cache created', 'Pod frontend started']
    : ['Service hello created', 'Pod frontend started', 'Service cache created', ...(restarted ? ['Pod frontend restarted'] : [])]
  return {
    controls: (
      <ControlBar>
        <Toggle label="create Service cache before the Pod" checked={cacheFirst} onChange={(v) => { setCacheFirst(v); setRestarted(false) }} />
        <Btn onClick={() => setRestarted(true)} disabled={cacheFirst || restarted}>kubectl rollout restart deployment/frontend</Btn>
      </ControlBar>
    ),
    main: (
      <>
        <Narration title={has ? 'Both Services are in the environment' : 'CACHE_* variables are missing'} tone={has ? 'ok' : 'warn'}>
          The kubelet injects <code>{'{SVCNAME}'}_SERVICE_HOST</code> / <code>_PORT</code> (and Docker-link-style variables) for every Service in the Pod's namespace <b>that exists when the Pod starts</b>. Environment variables never change in a running process, so a Service created later is invisible until the Pod is recreated. DNS has no such ordering problem.
        </Narration>
        <ol className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Timeline">
          {timeline.map((t, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className={cx('rounded-md border px-1.5 py-0.5', t.startsWith('Pod') ? 'border-[var(--e-gor)] text-ink' : 'border-line text-ink-2')}>{i + 1}. {t}</span>
              {i < timeline.length - 1 && <span aria-hidden className="text-ink-3">→</span>}
            </li>
          ))}
        </ol>
      </>
    ),
    files: [
      { name: 'env (frontend Pod)', lang: 'shell', code: `# the container image must include env (distroless does not); grep runs locally\n$ kubectl exec deploy/frontend -n ${NS} -- env | grep -E '^(HELLO|CACHE)_' | sort\n${env.join('\n')}${has ? '' : '\n# (no CACHE_* variables)'}`, mark: has ? env.map((_, i) => i + 3).filter((i) => i > 9) : [], note: 'Set enableServiceLinks: false in the Pod spec to turn these variables off.' },
    ],
  }
}

const HEADLESS_YAML = `apiVersion: v1
kind: Service
metadata:
  name: db
  namespace: shop
spec:
  clusterIP: None        # headless: no virtual IP, DNS returns Pod IPs
  selector:
    app: db
  ports:
    - name: postgres
      port: 5432
`

const LOOKUP_GO = `package main

import (
	"context"
	"fmt"
	"net"
	"time"
)

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	// Headless Service: one A record per ready Pod, so the client
	// sees every backend and can choose (client-side discovery).
	addrs, err := net.DefaultResolver.LookupHost(ctx, "db.shop.svc.cluster.local")
	if err != nil {
		fmt.Println("lookup:", err)
		return
	}
	for _, a := range addrs {
		fmt.Println(a)
	}
}
`

function useHeadlessTab(): TabOut {
  const [ready, setReady] = useState([true, true, true])
  const normal = lookup('hello.shop.svc.cluster.local', ready).answer
  const headless = lookup('db.shop.svc.cluster.local', ready).answer
  return {
    controls: (
      <ControlBar>
        {DB_PODS.map((p, i) => (
          <Toggle key={p.name} label={`${p.name} Ready`} checked={ready[i]} onChange={(v) => setReady((r) => r.map((x, j) => (j === i ? v : x)))} />
        ))}
      </ControlBar>
    ),
    main: (
      <>
        <Narration title="Normal vs headless Service">
          A normal Service name resolves to <b>one</b> stable ClusterIP; kube-proxy then picks a Pod per connection. A headless Service (<code>clusterIP: None</code>) has no virtual IP: DNS returns the IPs of the <b>ready</b> Pods directly, and StatefulSet Pods also get their own stable names such as <code>db-0.db.shop.svc.cluster.local</code>.
        </Narration>
        <div className="grid gap-2 @md:grid-cols-2">
          <Region label="hello (ClusterIP)" tone="network">
            <p className="font-mono text-xs text-ink-2">A? hello.shop.svc.cluster.local</p>
            <ul className="mt-1 space-y-0.5">{normal.map((a) => <li key={a}><Tag tone="info" icon="⇄">{a} (virtual)</Tag></li>)}</ul>
          </Region>
          <Region label="db (headless)" tone="state">
            <p className="font-mono text-xs text-ink-2">A? db.shop.svc.cluster.local</p>
            <ul className="mt-1 space-y-0.5">
              {DB_PODS.map((p, i) => (
                <li key={p.name}>{ready[i] ? <Tag tone="ok">{p.ip} ({p.name})</Tag> : <Tag tone="muted" icon="∅">{p.name}: not ready, not returned</Tag>}</li>
              ))}
            </ul>
            {headless.length === 0 && <p className="mt-1 text-xs text-err">✕ no ready Pods: the name has no A records</p>}
          </Region>
        </div>
      </>
    ),
    files: [
      { name: 'db-service.yaml', lang: 'yaml', code: HEADLESS_YAML, mark: [7] },
      { name: 'lookup.go', lang: 'go', code: LOOKUP_GO, mark: [16], note: 'Compiles with Go 1.27 (standard library only). Inside the cluster it prints one IP per ready db Pod.' },
    ],
  }
}

const SERVER_MSGS: SeqMsg[] = [
  { from: 0, to: 1, label: 'A? hello.shop.svc…', kind: 'config' },
  { from: 1, to: 0, label: '10.96.40.11', detail: 'one ClusterIP', kind: 'config' },
  { from: 0, to: 2, label: 'connect 10.96.40.11:80', kind: 'req' },
  { from: 2, to: 3, label: 'DNAT → 10.244.2.4:8080', detail: 'kube-proxy rules pick a Pod', kind: 'network' },
  { from: 3, to: 0, label: '200 OK', kind: 'req' },
]
const CLIENT_MSGS: SeqMsg[] = [
  { from: 0, to: 1, label: 'A? db.shop.svc…', kind: 'config' },
  { from: 1, to: 0, label: '3 Pod IPs', detail: '10.244.1.20, .2.21, .3.22', kind: 'config' },
  { from: 0, to: 0, label: 'client picks a backend', detail: 'round robin / least-loaded', note: true, kind: 'workload' },
  { from: 0, to: 2, label: 'request 1 → db-0', kind: 'req' },
  { from: 0, to: 3, label: 'request 2 → db-1', kind: 'req' },
  { from: 0, to: 4, label: 'request 3 → db-2', kind: 'req' },
]

function useCompareTab(): TabOut {
  const [kind, setKind] = useState<'server' | 'client'>('server')
  const msgs = kind === 'server' ? SERVER_MSGS : CLIENT_MSGS
  const st = useStepper(msgs.length, 1100)
  const rows: [string, string, string][] = [
    ['Who picks the backend', 'the platform (kube-proxy, load balancer)', 'the client library'],
    ['Client complexity', 'none: one address', 'needs a resolver + balancing policy'],
    ['Long-lived connections (gRPC, HTTP/2)', 'all requests stick to one Pod', 'spread per request across Pods'],
    ['Reacts to Pod changes', 'immediately (rules update)', 'on re-resolve / watch; DNS caching delays it'],
    ['Examples', 'ClusterIP Service, cloud LB', 'headless Service + gRPC round_robin, Consul/etcd registries'],
  ]
  return {
    controls: (
      <ControlBar>
        <Seg label="Discovery" value={kind} onChange={(v) => { setKind(v); st.reset() }} options={[{ value: 'server', label: 'server-side' }, { value: 'client', label: 'client-side' }]} />
        <StepControls s={st} label="Discovery steps" />
      </ControlBar>
    ),
    main: (
      <>
        <SeqDiagram
          actors={kind === 'server' ? ['client Pod', 'CoreDNS', 'ClusterIP rules', 'Pod hello'] : ['client Pod', 'CoreDNS', 'db-0', 'db-1', 'db-2']}
          msgs={msgs}
          upto={st.index}
          ariaLabel={`${kind}-side discovery sequence, step ${st.index + 1}: ${msgs[st.index].label}`}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-xs">
            <thead className="text-ink-3"><tr><th className="py-1 pr-2 font-medium" scope="col">Aspect</th><th className="py-1 pr-2 font-medium" scope="col">Server-side</th><th className="py-1 font-medium" scope="col">Client-side</th></tr></thead>
            <tbody className="divide-y divide-line text-ink-2">
              {rows.map(([a, s, c]) => <tr key={a}><th scope="row" className="py-1 pr-2 font-medium text-ink">{a}</th><td className={cx('py-1 pr-2', kind === 'server' && 'text-ink')}>{s}</td><td className={cx('py-1', kind === 'client' && 'text-ink')}>{c}</td></tr>)}
            </tbody>
          </table>
        </div>
      </>
    ),
    files: [
      { name: 'lookup.go', lang: 'go', code: LOOKUP_GO, mark: [16], note: 'Client-side discovery starts with a lookup that returns all backends.' },
      { name: 'db-service.yaml', lang: 'yaml', code: HEADLESS_YAML, mark: [7] },
    ],
  }
}

type Tab = 'dns' | 'env' | 'headless' | 'compare'

export default function ServiceDiscovery() {
  const [tab, setTab] = useState<Tab>('dns')
  const dns = useDnsTab()
  const env = useEnvTab()
  const head = useHeadlessTab()
  const cmp = useCompareTab()
  const t = { dns, env, headless: head, compare: cmp }[tab]
  return (
    <Scenario
      title="Service discovery: DNS, env vars, headless, client vs server"
      intro={<>A Go service calls <code>http.Get("http://hello/")</code> and it just works. Here is how the name <code>hello</code> becomes an IP inside Kubernetes, and the alternatives.</>}
      toolbar={<Seg hideLabel label="Topic" value={tab} onChange={setTab} options={[{ value: 'dns', label: 'DNS' }, { value: 'env', label: 'Env vars' }, { value: 'headless', label: 'Headless' }, { value: 'compare', label: 'Client vs server' }]} />}
      controls={t.controls}
      main={
        <>
          {tab === 'dns' && (
            <div className="grid gap-1.5 @2xl:grid-cols-3">
              <NodeBox kind="workload" title={`frontend Pod (ns ${NS})`} sub="resolver reads /etc/resolv.conf" />
              <NodeBox kind="config" title="CoreDNS 10.96.0.10" sub="answers *.cluster.local from the API" />
              <NodeBox kind="network" title="upstream DNS" sub="for everything else" />
            </div>
          )}
          {t.main}
        </>
      }
      side={<ConfigPanel key={tab} label="Files and commands" files={t.files} />}
      legend={<KindLegend kinds={[{ kind: 'workload', label: 'Pod' }, { kind: 'config', label: 'DNS' }, { kind: 'network', label: 'Service / proxy' }, { kind: 'state', label: 'stateful backend' }]} />}
      guide={[
        { try: 'DNS tab: resolve hello, then hello.payments.', observe: 'hello hits on the first try (same namespace); hello.payments needs the second search domain.', why: 'The full name is <service>.<namespace>.svc.cluster.local; search domains let you omit the parts that match your own namespace.' },
        { try: 'Resolve api.github.com, then hello.payments.svc.cluster.local. (with the trailing dot).', observe: 'api.github.com costs 4 queries (3 NXDOMAINs first). The trailing dot needs exactly 1.', why: 'ndots:5 makes most names "relative". For external hosts called in hot paths, use a trailing dot or lower ndots via dnsConfig.' },
        { try: 'Env vars tab: leave cache created after the Pod, then restart the Pod.', observe: 'CACHE_* appears only after the restart.', why: 'Env vars are fixed at process start. Prefer DNS; it has no creation-order dependency.' },
        { try: 'Headless tab: untick db-2 Ready.', observe: 'The headless name drops that IP; the normal Service still returns one ClusterIP.', why: 'Headless DNS is how StatefulSets (databases, Kafka) and client-side balancers see individual Pods.' },
        { try: 'Client vs server tab: step through both.', observe: 'Server-side: one address, the platform picks. Client-side: the client gets every backend and spreads requests itself.', why: 'With gRPC/HTTP2 a single long-lived connection pins all requests to one Pod behind a ClusterIP; client-side balancing over a headless Service fixes that.' },
      ]}
      assumptions={
        <ul>
          <li>Cluster domain <code>cluster.local</code> (the default) and dnsPolicy ClusterFirst. IPs are illustrative; 192.0.2.50 stands in for a real external answer.</li>
          <li>Each candidate is shown as one A query; resolvers usually send A and AAAA in parallel, doubling the count. Search-list handling is the same for glibc, musl and Go's pure-Go resolver in the cases shown.</li>
          <li>Responses are not cached in the model. CoreDNS gives cluster records a short TTL (5s by default) and the usual Corefile adds <code>cache 30</code>; clients may cache too.</li>
          <li>Only ready Pods appear in headless DNS answers unless the Service sets <code>publishNotReadyAddresses: true</code>.</li>
        </ul>
      }
      docs={[
        { label: 'DNS for Services and Pods', url: 'https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/' },
        { label: 'Service: discovering services (env vars and DNS)', url: 'https://kubernetes.io/docs/concepts/services-networking/service/#environment-variables' },
        { label: 'Headless Services', url: 'https://kubernetes.io/docs/concepts/services-networking/service/#headless-services' },
        { label: 'StatefulSets (stable network identity)', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/' },
        { label: 'Debugging DNS resolution', url: 'https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/' },
        { label: 'Go net package: name resolution', url: 'https://pkg.go.dev/net#hdr-Name_Resolution' },
      ]}
    />
  )
}
