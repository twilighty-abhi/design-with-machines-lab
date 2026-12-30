/**
 * Ingress — host and path rules in front of several Services, TLS termination
 * with a Secret, and the ingress controller that actually does the proxying.
 * Path matching follows the Ingress spec: Prefix matches element-wise on
 * "/"-separated segments, Exact matches the whole path, longest path wins and
 * Exact beats Prefix on a tie. Gateway API is shown as the successor.
 */
import { useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Tag, cx, type Tone } from '../ui.tsx'
import { ingressYaml, linesWith } from '../snip.ts'

type PathType = 'Prefix' | 'Exact'
interface Rule { host: string; path: string; type: PathType; svc: string }

const LB = '198.51.100.20'
const TLS_HOSTS = ['shop.example.com']

const GATEWAY = `apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: web-gateway
spec:
  gatewayClassName: example-gateway-class
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: shop.example.com
      tls:
        mode: Terminate
        certificateRefs:
          - name: shop-example-tls
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
spec:
  parentRefs:
    - name: web-gateway
  hostnames:
    - shop.example.com
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api
      backendRefs:
        - name: api
          port: 80
    - backendRefs:          # no matches = PathPrefix "/"
        - name: web
          port: 80
`

function rules(apiType: PathType): Rule[] {
  return [
    { host: 'shop.example.com', path: '/api', type: apiType, svc: 'api' },
    { host: 'shop.example.com', path: '/', type: 'Prefix', svc: 'web' },
    { host: 'admin.example.com', path: '/', type: 'Prefix', svc: 'admin' },
  ]
}

function pathMatches(r: Rule, path: string) {
  if (r.type === 'Exact') return path === r.path
  if (r.path === '/') return true
  const want = r.path.replace(/\/+$/, '').split('/')
  const got = path.split('/')
  return want.every((seg, i) => got[i] === seg)
}

interface Route { host: string; path: string; https: boolean; rule?: Rule; hostKnown: boolean; candidates: Rule[] }
function route(url: string, apiType: PathType): Route | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  const host = u.hostname
  const path = u.pathname || '/'
  const rs = rules(apiType).filter((r) => r.host === host)
  const cands = rs.filter((r) => pathMatches(r, path))
  const best = [...cands].sort((a, b) => b.path.length - a.path.length || (a.type === 'Exact' ? -1 : 1) - (b.type === 'Exact' ? -1 : 1))[0]
  return { host, path, https: u.protocol === 'https:', rule: best, hostKnown: rs.length > 0, candidates: cands }
}

const PRESETS = [
  'https://shop.example.com/api/orders/42',
  'https://shop.example.com/apix',
  'https://shop.example.com/cart',
  'https://shop.example.com/api',
  'https://admin.example.com/',
  'https://blog.example.com/',
  'http://shop.example.com/api/orders',
]

export default function Ingress() {
  const [url, setUrl] = useState(PRESETS[0])
  const [draft, setDraft] = useState(PRESETS[0])
  const [apiType, setApiType] = useState<PathType>('Prefix')
  const r = route(url, apiType)
  const st = useStepper(5, 1400)

  const go = (u: string) => { setUrl(u); setDraft(u); st.reset() }

  const certOk = r ? TLS_HOSTS.includes(r.host) : false
  const steps: { title: string; text: string; tone?: Tone; at: 'client' | 'ctrl' | 'svc' }[] = r
    ? [
        { at: 'client', title: '1. DNS → the controller\'s load balancer', text: `${r.host} resolves to ${LB}, the external address of the ingress controller's own Service (type LoadBalancer). Every host in this Ingress points at the same address.` },
        r.https
          ? certOk
            ? { at: 'ctrl', title: '2. TLS terminated at the controller', text: `The client sends SNI "${r.host}". The host is listed under spec.tls, so the controller presents the certificate from Secret shop-example-tls (type kubernetes.io/tls). Traffic is decrypted here.`, tone: 'ok' }
            : { at: 'ctrl', title: '2. TLS: no certificate for this host', text: `"${r.host}" is not in spec.tls, so the controller falls back to its default certificate (often self-signed). Browsers show a certificate warning. Add the host to spec.tls with a matching Secret.`, tone: 'warn' }
          : { at: 'ctrl', title: '2. Plain HTTP on port 80', text: 'No TLS. What happens on port 80 is controller-specific: many controllers redirect to HTTPS when the host has TLS configured; others serve the request in clear text.', tone: 'warn' },
        r.rule
          ? { at: 'ctrl', title: `3. Rule match: ${r.rule.host}${r.rule.path} (${r.rule.type})`, text: `Host header "${r.host}" selects the host rule. Matching paths: ${r.candidates.map((c) => `${c.path} (${c.type})`).join(', ')}. The longest match wins${r.candidates.length > 1 ? `, so ${r.rule.path}` : ''} → Service ${r.rule.svc}:80.`, tone: 'ok' }
          : { at: 'ctrl', title: '3. No rule matches', text: r.hostKnown ? `Host "${r.host}" has rules, but none matches path "${r.path}".` : `No rule for host "${r.host}" and no spec.defaultBackend. The controller's own default backend answers, typically 404 Not Found.`, tone: 'err' },
        r.rule
          ? { at: 'svc', title: `4. Proxied to Service ${r.rule.svc}`, text: 'The controller opens (or reuses) a connection to a ready endpoint of the Service, usually plain HTTP inside the cluster, and typically adds X-Forwarded-For / X-Forwarded-Proto so the Go app knows the original client and scheme.' }
          : { at: 'ctrl', title: '4. Default backend', text: 'Nothing is forwarded to your Services.', tone: 'err' },
        { at: 'client', title: '5. Response travels back', text: r.rule ? `The response goes back through the controller, which re-encrypts it on the client's ${r.https ? 'TLS' : 'plain'} connection.` : 'The client receives the controller\'s 404.', tone: r.rule ? 'ok' : 'err' },
      ]
    : [{ at: 'client', title: 'Invalid URL', text: 'Enter an http:// or https:// URL.', tone: 'err' }]
  const cur = steps[Math.min(st.index, steps.length - 1)]

  const yaml = apiType === 'Exact' ? ingressYaml.replace('pathType: Prefix', 'pathType: Exact') : ingressYaml
  const ylines = yaml.split('\n')
  const marks: number[] = []
  if (r?.rule) {
    const hostLine = ylines.findIndex((l) => l.includes(`- host: ${r.rule!.host}`))
    const pathLine = ylines.findIndex((l, i) => i > hostLine && l.trim() === `- path: ${r.rule!.path}`)
    if (hostLine >= 0) marks.push(hostLine + 1)
    if (pathLine >= 0) for (let i = pathLine; i < pathLine + 7; i++) marks.push(i + 1)
  }
  if (st.index === 1 && r?.https) marks.push(...linesWith(yaml, 'tls:', 'secretName', '- shop.example.com'))

  const svcBox = (svc: string) => {
    const hit = r?.rule?.svc === svc
    return <NodeBox key={svc} kind="network" title={`Service ${svc}`} sub="→ Pods" active={hit && cur.at === 'svc'} status={hit ? <Tag tone="ok" icon="→">routed</Tag> : undefined} dim={!!r?.rule && !hit} />
  }

  return (
    <Scenario
      packets
      title="Ingress: host and path routing with TLS"
      intro={<>An <b>Ingress</b> is just a set of routing rules stored in the API. An <b>ingress controller</b> (a reverse proxy running in the cluster) watches those rules and does the work: terminate TLS, match host and path, proxy to a Service. Type or pick a URL.</>}
      toolbar={<Seg hideLabel label="pathType of /api" value={apiType} onChange={(v) => { setApiType(v); st.reset() }} options={[{ value: 'Prefix', label: '/api: Prefix' }, { value: 'Exact', label: '/api: Exact' }]} />}
      controls={
        <div className="space-y-2">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(draft.trim()) }}>
            <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink-3">
              URL
              <input value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 font-mono text-sm text-ink" />
            </label>
            <Btn variant="primary" onClick={() => go(draft.trim())}>Send</Btn>
          </form>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Example URLs">
            {PRESETS.map((p) => (
              <Btn key={p} pressed={p === url} onClick={() => go(p)} className="min-h-6 px-1.5 py-0 font-mono text-[11px]">{p.replace('https://', '').replace('http://', 'http: ')}</Btn>
            ))}
          </div>
          <StepControls s={st} label="Request steps" />
        </div>
      }
      main={
        <>
          <Narration title={cur.title} tone={cur.tone}>{cur.text}</Narration>
          <div className="grid gap-2 @lg:grid-cols-[9rem_minmax(0,1fr)_9rem] @lg:items-center">
            <NodeBox kind="req" title="client" sub={r ? `${r.https ? 'https' : 'http'} → ${r.host}` : '—'} active={cur.at === 'client'} />
            <Region label="ingress controller (e.g. a Gateway/Ingress implementation)" tone="network">
              <NodeBox kind="network" title={`LB ${LB} → controller Pods`} sub="watches Ingress objects, proxies traffic" active={cur.at === 'ctrl'} blocked={cur.at === 'ctrl' && cur.tone === 'err'} status={r && r.https ? (certOk ? <Tag tone="ok">TLS ok</Tag> : <Tag tone="warn">default cert</Tag>) : <Tag tone="warn" icon="!">no TLS</Tag>}>
                <ul className="space-y-0.5 font-mono text-[11px]" aria-label="Rules">
                  {rules(apiType).map((rl) => {
                    const hit = r?.rule === undefined ? false : r.rule.host === rl.host && r.rule.path === rl.path
                    const cand = r?.candidates.some((c) => c.host === rl.host && c.path === rl.path)
                    return (
                      <li key={rl.host + rl.path} className={cx('flex flex-wrap gap-x-1.5 rounded px-1', hit ? 'bg-accent-soft text-ink' : 'text-ink-3')}>
                        <span aria-hidden>{hit ? '▸' : cand ? '·' : ' '}</span>
                        {rl.host}{rl.path} <span className="text-ink-3">{rl.type}</span> → {rl.svc}
                        {hit && <span className="sr-only">(selected rule)</span>}
                        {!hit && cand && <span className="text-ink-3">(matches, shorter)</span>}
                      </li>
                    )
                  })}
                </ul>
              </NodeBox>
            </Region>
            <div className="grid gap-1.5">{['api', 'web', 'admin'].map(svcBox)}</div>
          </div>
        </>
      }
      side={
        <ConfigPanel
          label="Ingress, Gateway API and commands"
          files={[
            { name: 'ingress.yaml', lang: 'yaml', code: yaml, mark: marks, note: <>Only shop.example.com is listed under <code>tls</code>. <code>ingressClassName</code> selects which controller implements it.</> },
            { name: 'gateway.yaml', lang: 'yaml', code: GATEWAY, mark: linesWith(GATEWAY, 'mode: Terminate', 'type: PathPrefix'), note: 'The same routing with Gateway API, which the Kubernetes project recommends over Ingress.' },
            { name: 'terminal', lang: 'shell', code: `$ kubectl create secret tls shop-example-tls --cert=fullchain.pem --key=privkey.pem\n$ kubectl apply -f ingress.yaml\n$ kubectl get ingress shop\n$ kubectl describe ingress shop\n$ curl -v --resolve shop.example.com:443:${LB} https://shop.example.com/api/orders/42`, mark: [1] },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'client' }, { kind: 'network', label: 'controller / Service' }]} />}
      guide={[
        { try: 'Send shop.example.com/api/orders/42, then /cart.', observe: 'Both match "/", but /api/… also matches "/api", which is longer and wins.', why: 'Rules are not evaluated top to bottom: the longest matching path wins, and Exact beats Prefix on a tie.' },
        { try: 'Send shop.example.com/apix.', observe: 'It goes to web, not api.', why: 'Prefix matching compares whole path segments: /api matches /api and /api/x but not /apix.' },
        { try: 'Switch to "/api: Exact" and send /api/orders/42 and /api.', observe: 'Only exactly /api reaches the api Service; /api/orders/42 falls back to "/" (web).', why: 'Exact means the whole path, character for character (even a trailing slash differs).' },
        { try: 'Send admin.example.com and blog.example.com.', observe: 'admin routes correctly but gets the default certificate; blog has no rule and gets the controller\'s 404.', why: 'Routing (rules) and certificates (spec.tls) are configured separately per host.' },
      ]}
      assumptions={
        <ul>
          <li>The Ingress object does nothing without a controller; behavior on HTTP→HTTPS redirects, default backends and default certificates varies by controller.</li>
          <li>The Ingress API is frozen (stable, still supported, no new features). The Kubernetes project recommends Gateway API; the widely used ingress-nginx controller was retired in March 2026.</li>
          <li>Host matching here is exact; Ingress also supports wildcard hosts like <code>*.example.com</code> (one DNS label).</li>
          <li>Addresses are from documentation ranges (198.51.100.0/24).</li>
        </ul>
      }
      docs={[
        { label: 'Ingress (path types and matching)', url: 'https://kubernetes.io/docs/concepts/services-networking/ingress/' },
        { label: 'Ingress controllers', url: 'https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/' },
        { label: 'Gateway API (Kubernetes docs)', url: 'https://kubernetes.io/docs/concepts/services-networking/gateway/' },
        { label: 'Gateway API project', url: 'https://gateway-api.sigs.k8s.io/' },
        { label: 'Secrets (kubernetes.io/tls)', url: 'https://kubernetes.io/docs/concepts/configuration/secret/' },
        { label: 'Ingress NGINX retirement (Kubernetes blog, Nov 2025)', url: 'https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/' },
      ]}
    />
  )
}
