/**
 * Reverse proxy — what nginx (or Caddy) in front of Go services actually does:
 * TLS termination and routing, X-Forwarded-For, upstream connection reuse,
 * response buffering for slow clients, timeouts with failover to the next
 * upstream, and passive vs active health checks. Each mode is a sequence
 * diagram derived from the toggles.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, Scenario, Seg, SeqDiagram, Toggle, type SeqMsg, type Tone } from '../ui.tsx'
import { caddyfile, linesWith, nginxConf } from '../snip.ts'

type Mode = 'routing' | 'xff' | 'keepalive' | 'buffering' | 'failover' | 'health'
type Fail = 'refused' | 'no-answer' | 'slow'
interface Step { m: SeqMsg; title: string; text: string; tone?: Tone }
interface Built { actors: string[]; steps: Step[]; marks: number[]; caddy?: boolean }

const C = 0, P = 1, B1 = 2, B2 = 3

function build(mode: Mode, o: { forged: boolean; keepalive: boolean; buffering: boolean; fail: Fail; method: 'GET' | 'POST'; b2NotReady: boolean }): Built {
  const actors = ['client', 'nginx', 'backend-1 :8080', 'backend-2 :8080']
  const ln = (...n: string[]) => linesWith(nginxConf, ...n)
  switch (mode) {
    case 'routing':
      return {
        actors,
        marks: [...ln('listen 80', 'return 301', 'listen 443', 'ssl_certificate', 'location /api/', 'proxy_pass', 'location / {', 'try_files')],
        steps: [
          { m: { from: C, to: P, label: 'GET http://shop.example.com/', kind: 'req' }, title: 'Plain HTTP arrives on :80', text: 'The first server block listens on port 80 for this host name.' },
          { m: { from: P, to: C, label: '301 → https://shop.example.com/', kind: 'req' }, title: 'Redirect to HTTPS', text: 'return 301 https://$host$request_uri; — the proxy upgrades every client to TLS before any app code runs.' },
          { m: { from: C, to: P, label: 'TCP + TLS 1.3 handshake', detail: 'certificate for shop.example.com', kind: 'gate' }, title: 'TLS terminates at the proxy', text: 'nginx holds the certificate and private key. Your Go services never see TLS; the proxy is the single place to rotate certificates.' },
          { m: { from: C, to: P, label: 'GET /api/users  (HTTP/2, encrypted)', kind: 'req' }, title: 'Request decrypted', text: 'nginx speaks HTTP/2 to the client (http2 on) and picks the location with the longest matching prefix: /api/.' },
          { m: { from: P, to: B1, label: 'GET /api/users HTTP/1.1', detail: 'Host: shop.example.com · X-Forwarded-Proto: https', kind: 'req' }, title: 'Proxied to an upstream', text: 'proxy_pass without a URI forwards the path unchanged. The upstream group balances round-robin (the default) across backend-1 and backend-2, over plain HTTP/1.1 inside the private network.' },
          { m: { from: B1, to: P, label: '200 OK  application/json', kind: 'req' }, title: 'Backend responds', text: 'The Go server sees a normal HTTP request; X-Forwarded-Proto tells it the client used HTTPS (useful for redirects and secure cookies).' },
          { m: { from: P, to: C, label: '200 OK  (re-encrypted)', kind: 'req' }, title: 'Back to the client', text: 'The proxy re-encrypts the response on the client\'s TLS connection.' },
          { m: { from: C, to: P, label: 'GET /app.js', kind: 'req' }, title: 'A static file', text: 'Does not start with /api/, so location / matches.' },
          { m: { from: P, to: P, label: 'try_files /srv/www/app.js', note: true, kind: 'network' }, title: 'Served from disk', text: 'nginx serves the file itself; no upstream is involved. A path that does not exist falls back to /index.html (single-page app routing).' },
          { m: { from: P, to: C, label: '200 OK  app.js', kind: 'req' }, title: 'Done', text: 'One public entry point routes to many internal destinations.', tone: 'ok' },
        ],
      }
    case 'xff': {
      const a = ['client 203.0.113.7', 'corp proxy 198.51.100.9', 'nginx 10.0.0.5', 'backend-1']
      const inXff = o.forged ? 'X-Forwarded-For: 1.2.3.4' : '(no X-Forwarded-For)'
      const afterCorp = o.forged ? '1.2.3.4, 203.0.113.7' : '203.0.113.7'
      const afterNginx = `${afterCorp}, 198.51.100.9`
      return {
        actors: a,
        marks: ln('X-Forwarded-For'),
        steps: [
          { m: { from: 0, to: 1, label: 'GET /api/me', detail: inXff, kind: 'req' }, title: o.forged ? 'Client forges a header' : 'Client sends a request', text: o.forged ? 'Any client can put any X-Forwarded-For value in its request. It is just text.' : 'The client is behind its company\'s forward proxy.' },
          { m: { from: 1, to: 2, label: 'GET /api/me', detail: `X-Forwarded-For: ${afterCorp}`, kind: 'req' }, title: 'The corporate proxy appends', text: 'Each proxy appends the address it received the connection from. The TCP source nginx sees is now 198.51.100.9, not the client.' },
          { m: { from: 2, to: 3, label: 'GET /api/me', detail: `X-Forwarded-For: ${afterNginx}`, kind: 'req' }, title: '$proxy_add_x_forwarded_for', text: 'nginx appends $remote_addr (198.51.100.9) to whatever it received. In Go, r.RemoteAddr is now 10.0.0.5:xxxxx — the proxy, not the client.' },
          { m: { from: 3, to: 3, label: 'which IP is the client?', detail: `rightmost untrusted: ${o.forged ? '203.0.113.7' : '203.0.113.7'}`, note: true, kind: 'config' }, title: 'Parse from the right', text: `Walk the list from the right, skipping addresses of proxies you trust (your nginx added the last entry). The first untrusted one is the best client IP you can know. Taking the leftmost entry${o.forged ? ' would give the forged 1.2.3.4' : ' is spoofable'} — never use it for rate limits or auth.`, tone: o.forged ? 'warn' : 'ok' },
        ],
      }
    }
    case 'keepalive': {
      const steps: Step[] = []
      for (let r = 1; r <= 3; r++) {
        steps.push({ m: { from: C, to: P, label: `GET /api/items/${r}`, kind: 'req' }, title: `Request ${r} arrives`, text: 'The client reuses its own TLS connection to nginx (HTTP/2).' })
        if (!o.keepalive || r === 1)
          steps.push({ m: { from: P, to: B1, label: 'SYN → SYN-ACK → ACK', detail: 'new TCP connection: +1 RTT', kind: 'network' }, title: o.keepalive ? 'First request opens a connection' : `New upstream connection #${r}`, text: o.keepalive ? 'With keepalive 32, the connection will be kept idle in a pool for the next request.' : 'Without upstream keepalive nginx opens a TCP connection per request and closes it after the response. Closed connections sit in TIME_WAIT on the proxy; at high request rates this can exhaust ephemeral ports.', tone: o.keepalive ? undefined : 'warn' })
        else steps.push({ m: { from: P, to: P, label: 'reuse idle connection', detail: 'from the keepalive pool', note: true, kind: 'network' }, title: 'Connection reused', text: 'No handshake: the request goes out on an idle pooled connection. Requires proxy_http_version 1.1 and clearing the Connection header.', tone: 'ok' })
        steps.push({ m: { from: P, to: B1, label: `GET /api/items/${r} HTTP/1.1`, kind: 'req' }, title: 'Forwarded', text: 'Request sent upstream.' })
        steps.push({ m: { from: B1, to: P, label: '200 OK', kind: 'req' }, title: 'Response', text: o.keepalive ? 'The connection goes back to the pool.' : 'nginx closes the upstream connection.' })
      }
      steps.push({ m: { from: P, to: P, label: o.keepalive ? '1 handshake for 3 requests' : '3 handshakes for 3 requests', note: true, kind: 'network' }, title: 'Summary', text: o.keepalive ? 'Connection reuse saves a round trip and kernel work per request. Go\'s http.Server keeps connections alive by default, so it pairs well.' : 'Turn keepalive back on to see the difference.', tone: o.keepalive ? 'ok' : 'warn' })
      return { actors: actors.slice(0, 3), marks: ln('keepalive 32', 'proxy_http_version', 'Connection ""'), steps }
    }
    case 'buffering': {
      const on = o.buffering
      return {
        actors: ['slow client (3G)', 'nginx', 'backend-1 :8080'],
        marks: ln('proxy_buffering'),
        steps: [
          { m: { from: 0, to: 1, label: 'GET /api/report.csv', kind: 'req' }, title: 'A slow client asks for 2 MB', text: 'At ~500 KB/s the download will take about 4 seconds.' },
          { m: { from: 1, to: 2, label: 'GET /api/report.csv', kind: 'req' }, title: 'Forwarded', text: 'The backend generates the file quickly.' },
          on
            ? { m: { from: 2, to: 1, label: '200 OK  2 MB in ~10 ms', detail: 'LAN speed; spills to a temp file if buffers fill', kind: 'req' }, title: 'nginx reads it all at once', text: 'With proxy_buffering on, nginx reads the whole response from the upstream as fast as the LAN allows into memory buffers (or a temp file).', tone: 'ok' }
            : { m: { from: 2, to: 1, label: '200 OK  streamed …', detail: 'paced by the client: ~4 s', kind: 'req' }, title: 'Response passed through', text: 'With proxy_buffering off, nginx forwards data synchronously as it arrives, so the upstream can only send as fast as the client reads.', tone: 'warn' },
          on
            ? { m: { from: 2, to: 2, label: 'handler done, conn free', detail: 'after ~10 ms', note: true, kind: 'workload' }, title: 'The backend is free', text: 'The Go handler returns and its connection (and memory) are released almost immediately, ready for other requests.', tone: 'ok' }
            : { m: { from: 2, to: 2, label: 'handler blocked in Write', detail: 'for ~4 s', note: true, kind: 'workload' }, title: 'The backend is tied up', text: 'The handler goroutine blocks in Write for the whole slow download. Many slow clients can tie up many backend connections.', tone: 'warn' },
          { m: { from: 1, to: 0, label: '2 MB over ~4 s', kind: 'req' }, title: 'nginx drips data to the client', text: on ? 'nginx is built to hold thousands of slow connections cheaply. Turn buffering off only for streaming (Server-Sent Events, long polling) where latency matters more.' : 'The client gets the same bytes either way; the difference is who waits.' },
        ],
      }
    }
    case 'failover': {
      const steps: Step[] = [
        { m: { from: C, to: P, label: `${o.method} /api/orders`, kind: 'req' }, title: `${o.method} request`, text: o.method === 'GET' ? 'GET is idempotent: repeating it has no extra effect.' : 'POST is not idempotent: repeating it might create two orders.' },
      ]
      if (o.fail === 'refused') {
        steps.push(
          { m: { from: P, to: B1, label: 'SYN', lost: false, kind: 'network' }, title: 'Try backend-1', text: 'Round-robin picked backend-1.' },
          { m: { from: B1, to: P, label: 'RST (connection refused)', kind: 'network' }, title: 'Refused immediately', text: 'The process is down; the host answers RST. That counts as an "error" (and one failure toward max_fails=3).', tone: 'err' },
          { m: { from: P, to: B2, label: `${o.method} /api/orders`, kind: 'req' }, title: 'proxy_next_upstream error', text: 'The request was never sent, so even a POST is safe to pass to the next server.', tone: 'warn' },
          { m: { from: B2, to: P, label: '200 OK', kind: 'req' }, title: 'backend-2 answers', text: 'The client never noticed, apart from a few ms.' , tone: 'ok' },
        )
      } else if (o.fail === 'no-answer') {
        steps.push(
          { m: { from: P, to: B1, label: 'SYN …', lost: true, kind: 'network' }, title: 'Try backend-1', text: 'The host is unreachable or overloaded; no answer comes back.' },
          { m: { from: P, to: P, label: 'proxy_connect_timeout 2s', note: true, kind: 'gate' }, title: 'Connect timeout', text: 'After 2 s nginx gives up on backend-1. Keep connect timeouts short: inside a data center a healthy connect takes well under a millisecond.', tone: 'err' },
          { m: { from: P, to: B2, label: `${o.method} /api/orders`, kind: 'req' }, title: 'proxy_next_upstream timeout', text: 'Nothing was sent to backend-1, so retrying elsewhere is safe for any method.', tone: 'warn' },
          { m: { from: B2, to: P, label: '200 OK', kind: 'req' }, title: 'Success, 2 s late', text: 'Failover worked, but this request paid the 2 s timeout.', tone: 'ok' },
        )
      } else {
        steps.push(
          { m: { from: P, to: B1, label: `${o.method} /api/orders`, kind: 'req' }, title: 'Sent to backend-1', text: 'The connection works and the request is sent…' },
          { m: { from: P, to: P, label: 'proxy_read_timeout 30s', note: true, kind: 'gate' }, title: 'No response within 30 s', text: 'backend-1 is stuck (e.g. waiting on a locked database row).', tone: 'err' },
        )
        if (o.method === 'GET')
          steps.push(
            { m: { from: P, to: B2, label: 'GET /api/orders', kind: 'req' }, title: 'Retried on backend-2', text: 'timeout is in proxy_next_upstream and GET is idempotent, so nginx tries the next server.', tone: 'warn' },
            { m: { from: B2, to: P, label: '200 OK', kind: 'req' }, title: 'Success after 30 s', text: 'Correct, but slow. Your Go handler should enforce its own, shorter deadline (context timeout) so the proxy\'s timeout is a backstop.', tone: 'ok' },
          )
        else
          steps.push({ m: { from: P, to: C, label: '504 Gateway Timeout', kind: 'req' }, title: 'Not retried: 504', text: 'nginx does not pass a non-idempotent request (POST, PATCH, LOCK) to another server once it has been sent, unless you add non_idempotent. backend-1 may still create the order! Use idempotency keys so the client can retry safely.', tone: 'err' })
      }
      if (!(o.fail === 'slow' && o.method === 'POST')) steps.push({ m: { from: P, to: C, label: '200 OK', kind: 'req' }, title: 'Response to the client', text: `After max_fails=3 such failures within fail_timeout=10s, nginx marks backend-1 unavailable for 10 s and stops trying it (passive health checking).`, tone: 'ok' })
      return { actors, marks: ln('max_fails', 'proxy_connect_timeout', 'proxy_read_timeout', 'proxy_next_upstream'), steps }
    }
    case 'health': {
      const steps: Step[] = [
        { m: { from: P, to: B1, label: 'GET /readyz', detail: 'every 5 s', kind: 'gate' }, title: 'Active health check', text: 'Caddy probes each upstream in the background (health_uri, health_interval), independent of real traffic.' },
        { m: { from: B1, to: P, label: '200 OK', kind: 'gate' }, title: 'backend-1 healthy', text: 'Stays in rotation.', tone: 'ok' },
        { m: { from: P, to: B2, label: 'GET /readyz', detail: 'every 5 s', kind: 'gate' }, title: 'Probe backend-2', text: 'Same probe to the second upstream.' },
        o.b2NotReady
          ? { m: { from: B2, to: P, label: '503 not ready', kind: 'gate' }, title: 'backend-2 removed', text: 'A non-2xx answer marks backend-2 unhealthy; no user request is sent there until a probe passes again. (This is what readiness means: draining during shutdown makes /readyz fail first.)', tone: 'err' }
          : { m: { from: B2, to: P, label: '200 OK', kind: 'gate' }, title: 'backend-2 healthy', text: 'Both upstreams are in rotation.', tone: 'ok' },
        { m: { from: C, to: P, label: 'GET /api/a', kind: 'req' }, title: 'User request', text: 'Load balanced over healthy upstreams only.' },
        { m: { from: P, to: B1, label: 'GET /api/a', kind: 'req' }, title: 'To backend-1', text: 'Round robin.' },
        { m: { from: C, to: P, label: 'GET /api/b', kind: 'req' }, title: 'Next request', text: '' },
        o.b2NotReady
          ? { m: { from: P, to: B1, label: 'GET /api/b', kind: 'req' }, title: 'Also to backend-1', text: 'backend-2 is skipped. Compare: nginx open source only has passive checks (max_fails) — it must fail real requests before noticing; active health_check is an NGINX Plus feature.', tone: 'warn' }
          : { m: { from: P, to: B2, label: 'GET /api/b', kind: 'req' }, title: 'To backend-2', text: 'Round robin alternates while both are healthy.', tone: 'ok' },
      ]
      return { actors: ['client', 'Caddy', 'backend-1 :8080', 'backend-2 :8080'], marks: linesWith(caddyfile, 'health_uri', 'health_interval', 'lb_policy'), steps, caddy: true }
    }
  }
}

export default function ReverseProxy() {
  const [mode, setMode] = useState<Mode>('routing')
  const [forged, setForged] = useState(false)
  const [keepalive, setKeepalive] = useState(true)
  const [buffering, setBuffering] = useState(true)
  const [fail, setFail] = useState<Fail>('refused')
  const [method, setMethod] = useState<'GET' | 'POST'>('POST')
  const [b2NotReady, setB2] = useState(true)
  const b = useMemo(() => build(mode, { forged, keepalive, buffering, fail, method, b2NotReady }), [mode, forged, keepalive, buffering, fail, method, b2NotReady])
  const s = useStepper(b.steps.length, 1300)
  const i = Math.min(s.index, b.steps.length - 1)
  const st = b.steps[i]
  const ch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); s.reset() }
  const [tab, setTab] = useState(0)
  const activeTab = b.caddy ? 1 : tab

  return (
    <Scenario
      title="Reverse proxy: the front door to your services"
      intro={<>A <b>reverse proxy</b> accepts client connections on behalf of your servers. It terminates TLS, routes by host and path, balances load, protects backends from slow clients and failures, and adds headers so the app still knows who called.</>}
      controls={
        <div className="space-y-2">
          <Seg label="Topic" value={mode} onChange={ch(setMode)} options={[
            { value: 'routing', label: 'TLS + routing' },
            { value: 'xff', label: 'X-Forwarded-For' },
            { value: 'keepalive', label: 'connection reuse' },
            { value: 'buffering', label: 'buffering' },
            { value: 'failover', label: 'timeouts + failover' },
            { value: 'health', label: 'health checks' },
          ]} />
          <ControlBar>
            {mode === 'xff' && <Toggle label="client forges X-Forwarded-For: 1.2.3.4" checked={forged} onChange={ch(setForged)} />}
            {mode === 'keepalive' && <Toggle label={<>upstream <code className="font-mono text-xs">keepalive 32</code></>} checked={keepalive} onChange={ch(setKeepalive)} />}
            {mode === 'buffering' && <Toggle label={<><code className="font-mono text-xs">proxy_buffering on</code></>} checked={buffering} onChange={ch(setBuffering)} />}
            {mode === 'failover' && (
              <>
                <Seg label="backend-1" value={fail} onChange={ch(setFail)} options={[{ value: 'refused', label: 'process down' }, { value: 'no-answer', label: 'host unreachable' }, { value: 'slow', label: 'hangs after request' }]} />
                <Seg label="method" value={method} onChange={ch(setMethod)} options={[{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }]} />
              </>
            )}
            {mode === 'health' && <Toggle label="backend-2 /readyz returns 503" checked={b2NotReady} onChange={ch(setB2)} />}
            <StepControls s={s} label="Sequence steps" />
          </ControlBar>
        </div>
      }
      main={
        <>
          <Narration title={`${i + 1}. ${st.title}`} tone={st.tone}>{st.text || ' '}</Narration>
          <SeqDiagram actors={b.actors} msgs={b.steps.map((x) => x.m)} upto={i} ariaLabel={`Sequence diagram, step ${i + 1} of ${b.steps.length}: ${st.m.label}`} />
        </>
      }
      side={
        <ConfigPanel
          label="Proxy config"
          active={activeTab}
          onActive={setTab}
          files={[
            { name: 'nginx.conf', lang: 'nginx', code: nginxConf, mark: b.caddy ? [] : b.marks, note: 'Server block excerpt (goes inside http { }). Requires nginx ≥ 1.25.1 for "http2 on".' },
            { name: 'Caddyfile', lang: 'caddy', code: caddyfile, mark: b.caddy ? b.marks : [], note: 'Caddy obtains and renews the certificate automatically and adds X-Forwarded-For/-Proto by default.' },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'HTTP request / response' }, { kind: 'network', label: 'connection-level event' }, { kind: 'gate', label: 'TLS / timeout / health check' }]} />}
      guide={[
        { try: 'TLS + routing: step through all ten messages.', observe: 'TLS ends at nginx; /api/ goes to an upstream over plain HTTP, /app.js is served from disk.', why: 'Centralizing TLS and routing keeps every Go service simple: it only speaks HTTP on a private network.' },
        { try: 'X-Forwarded-For: tick "client forges".', observe: 'The forged value sits at the left of the list; the address your proxy appended is at the right.', why: 'Only entries added by proxies you control are trustworthy. Parse from the right.' },
        { try: 'Connection reuse: untick keepalive.', observe: 'Three upstream handshakes instead of one.', why: 'Each new TCP connection costs a round trip, CPU, and a TIME_WAIT entry. Pooling amortizes that.' },
        { try: 'Timeouts + failover: choose "hangs after request" and switch GET ↔ POST.', observe: 'GET is retried on backend-2; POST gets 504 Gateway Timeout.', why: 'Retrying is only safe if the request is idempotent or was never sent. Design APIs with idempotency keys.' },
        { try: 'Health checks: toggle backend-2\'s readiness.', observe: 'With 503 from /readyz, Caddy stops routing to backend-2 before any user request fails.', why: 'Active checks find problems proactively; passive checks (nginx OSS max_fails) learn from failed real requests.' },
      ]}
      assumptions={
        <ul>
          <li>One proxy, two upstreams on a private network; addresses are illustrative. The nginx file is a server-block excerpt that belongs inside <code>http {'{ }'}</code>.</li>
          <li>Round-robin is nginx's default balancing method. Caddy's default policy is <code>random</code>, so the Caddyfile sets <code>lb_policy round_robin</code> explicitly.</li>
          <li>Timings are illustrative. nginx's <code>proxy_read_timeout</code> is the time between two successive reads, not the total response time.</li>
          <li>Retries follow nginx's documented <code>proxy_next_upstream</code> behavior: a request with a non-idempotent method is not passed on once it has been sent to an upstream.</li>
          <li>Kubernetes Ingress controllers and cloud load balancers are reverse proxies too; the same concepts apply.</li>
        </ul>
      }
      docs={[
        { label: 'nginx: ngx_http_proxy_module', url: 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html' },
        { label: 'nginx: ngx_http_upstream_module (keepalive, max_fails)', url: 'https://nginx.org/en/docs/http/ngx_http_upstream_module.html' },
        { label: 'nginx: configuring HTTPS servers', url: 'https://nginx.org/en/docs/http/configuring_https_servers.html' },
        { label: 'nginx: ngx_http_v2_module (http2 on)', url: 'https://nginx.org/en/docs/http/ngx_http_v2_module.html' },
        { label: 'Caddy: reverse_proxy directive', url: 'https://caddyserver.com/docs/caddyfile/directives/reverse_proxy' },
        { label: 'MDN: X-Forwarded-For', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For' },
        { label: 'Go: httputil.ReverseProxy (a reverse proxy in Go)', url: 'https://pkg.go.dev/net/http/httputil#ReverseProxy' },
      ]}
    />
  )
}
