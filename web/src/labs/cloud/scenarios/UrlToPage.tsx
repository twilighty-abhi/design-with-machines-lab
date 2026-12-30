/**
 * URL to page — what happens between typing a URL and seeing the page:
 * DNS, TCP, TLS, the request through a load balancer to a Go server and a
 * database, the response, and rendering. An illustrative latency budget
 * waterfall reacts to the RTT and to caching / connection-reuse toggles.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Bar, ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Num, Scenario, Seg, Slider, Tag, Toggle, cx, type Kind } from '../ui.tsx'

const GO_HANDLER =
  "package main\n\nimport (\n\t\"context\"\n\t\"database/sql\"\n\t\"encoding/json\"\n\t\"errors\"\n\t\"log\"\n\t\"net/http\"\n\t\"time\"\n)\n\ntype product struct {\n\tID         int64  `json:\"id\"`\n\tName       string `json:\"name\"`\n\tPriceCents int64  `json:\"price_cents\"`\n}\n\ntype server struct{ db *sql.DB }\n\n// GET /products/{id}: one indexed lookup, bounded by a deadline.\nfunc (s *server) getProduct(w http.ResponseWriter, r *http.Request) {\n\tctx, cancel := context.WithTimeout(r.Context(), 200*time.Millisecond)\n\tdefer cancel()\n\n\tvar p product\n\terr := s.db.QueryRowContext(ctx,\n\t\t\"SELECT id, name, price_cents FROM products WHERE id = $1\", r.PathValue(\"id\"),\n\t).Scan(&p.ID, &p.Name, &p.PriceCents)\n\tswitch {\n\tcase errors.Is(err, sql.ErrNoRows):\n\t\thttp.NotFound(w, r)\n\t\treturn\n\tcase err != nil:\n\t\thttp.Error(w, \"temporarily unavailable\", http.StatusServiceUnavailable)\n\t\treturn\n\t}\n\tw.Header().Set(\"Content-Type\", \"application/json\")\n\tw.Header().Set(\"Cache-Control\", \"public, max-age=60\")\n\tjson.NewEncoder(w).Encode(p)\n}\n\nfunc main() {\n\t// Needs a driver import, e.g. _ \"github.com/jackc/pgx/v5/stdlib\" (registers \"pgx\").\n\tdb, err := sql.Open(\"pgx\", \"postgres://app@db:5432/shop\")\n\tif err != nil {\n\t\tlog.Fatal(err)\n\t}\n\tdb.SetMaxOpenConns(20) // pooled: no TCP/TLS handshake to the DB per request\n\n\ts := &server{db: db}\n\tmux := http.NewServeMux()\n\tmux.HandleFunc(\"GET /products/{id}\", s.getProduct)\n\tlog.Fatal(http.ListenAndServe(\":8080\", mux))\n}\n"

type Hop = 'browser' | 'dns' | 'lb' | 'go' | 'db'
interface Phase { id: string; label: string; who: Hop; dur: number; kind: Kind; note: string; net: boolean; parallelWith?: string }
type Db = 'indexed' | 'cache' | 'noindex'

function phases(rtt: number, dnsCached: boolean, warm: boolean, tls: '1.3' | '1.2', db: Db): Phase[] {
  const h = rtt / 2
  const dbMs = db === 'indexed' ? 3 : db === 'cache' ? 0.5 : 120
  const p: Phase[] = [
    { id: 'url', label: 'Parse URL, check caches', who: 'browser', dur: 1, kind: 'control', net: false, note: 'The browser parses the URL, upgrades to https if the site is on its HSTS list, and checks its HTTP cache. A fresh cached copy would end the story here.' },
    { id: 'dns', label: 'DNS lookup', who: 'dns', dur: dnsCached ? 0 : 40, kind: 'network', net: true, note: dnsCached ? 'The address is in the browser/OS cache: no lookup.' : 'The OS asks its recursive resolver for shop.example.com (see the DNS scenario). Cost depends on what the resolver has cached.' },
    { id: 'tcp', label: 'TCP handshake', who: 'lb', dur: warm ? 0 : rtt, kind: 'network', net: true, note: warm ? 'An open keep-alive connection is reused: no handshake.' : `SYN, SYN-ACK, ACK with the load balancer: 1 RTT (${rtt} ms) before any data.` },
    { id: 'tls', label: `TLS ${tls} handshake`, who: 'lb', dur: warm ? 0 : tls === '1.3' ? rtt : 2 * rtt, kind: 'gate', net: true, note: warm ? 'The existing connection is already encrypted.' : tls === '1.3' ? 'TLS 1.3: 1 RTT. The load balancer terminates TLS with the site certificate.' : 'TLS 1.2 needs 2 RTT for a full handshake.' },
    { id: 'req', label: 'Request to load balancer', who: 'lb', dur: h, kind: 'req', net: true, note: `GET /products/42 travels to the load balancer: half a round trip (${h} ms).` },
    { id: 'lb', label: 'LB picks a backend', who: 'lb', dur: 1, kind: 'network', net: false, note: 'The L7 load balancer chooses a healthy Go instance and forwards the request over an already-open (pooled) connection inside the datacenter, adding X-Forwarded-For.' },
    { id: 'go', label: 'Go: routing + middleware', who: 'go', dur: 0.5, kind: 'control', net: false, note: 'net/http runs the request on its own goroutine; ServeMux matches GET /products/{id}; middleware (logging, auth) runs.' },
    { id: 'db', label: db === 'cache' ? 'Cache hit (Redis)' : 'Database query', who: 'db', dur: dbMs, kind: 'state', net: false, note: db === 'indexed' ? 'One indexed lookup on a pooled connection: a few ms including the datacenter round trip.' : db === 'cache' ? 'Served from an in-memory cache: well under a millisecond plus the round trip.' : 'A missing index forces a sequential scan: 120 ms. Server time now dominates the budget.' },
    { id: 'enc', label: 'Encode JSON / render HTML', who: 'go', dur: 1, kind: 'control', net: false, note: 'The handler writes headers and the body. The first byte leaves the server.' },
    { id: 'resp', label: 'Response to browser', who: 'browser', dur: h + 1, kind: 'req', net: true, note: `Back through the load balancer to the browser: half a round trip. Time to first byte (TTFB) is reached here.` },
    { id: 'xfer', label: 'Rest of response (slow start)', who: 'browser', dur: warm ? 2 : rtt, kind: 'req', net: true, note: warm ? 'On a warm connection the congestion window is already large: the 30 KB body arrives in one go.' : 'A 30 KB page exceeds a new connection\'s initial congestion window (10 segments ≈ 14 KB), so the rest needs another round trip.' },
    { id: 'sub', label: 'Fetch CSS + JS', who: 'browser', dur: rtt + 10, kind: 'req', net: true, note: 'The parser discovers stylesheet and script tags and requests them (HTTP/2 multiplexes them on the same connection): another round trip.' },
    { id: 'render', label: 'Style, layout, paint', who: 'browser', dur: 30, kind: 'control', net: false, note: 'The browser builds the DOM and CSSOM, computes layout, paints and composites the first frame.' },
  ]
  return p
}

const HOPS: { id: Hop; title: string; sub: string; kind: Kind }[] = [
  { id: 'browser', title: 'Browser', sub: 'client', kind: 'req' },
  { id: 'dns', title: 'DNS resolver', sub: 'shop.example.com → IP', kind: 'network' },
  { id: 'lb', title: 'Load balancer', sub: 'TLS termination, L7', kind: 'network' },
  { id: 'go', title: 'Go server', sub: 'net/http, 3 replicas', kind: 'workload' },
  { id: 'db', title: 'PostgreSQL / cache', sub: 'pooled connections', kind: 'state' },
]

export default function UrlToPage() {
  const [rtt, setRtt] = useState(50)
  const [dnsCached, setDnsCached] = useState(false)
  const [warm, setWarm] = useState(false)
  const [tls, setTls] = useState<'1.3' | '1.2'>('1.3')
  const [db, setDb] = useState<Db>('indexed')
  const ps = useMemo(() => phases(rtt, dnsCached, warm, tls, db), [rtt, dnsCached, warm, tls, db])
  const starts = useMemo(() => {
    let t = 0
    return ps.map((p) => { const s = t; t += p.dur; return s })
  }, [ps])
  const total = starts[starts.length - 1] + ps[ps.length - 1].dur
  const s = useStepper(ps.length, 1400)
  const cur = ps[s.index]
  const end = (id: string) => { const i = ps.findIndex((p) => p.id === id); return starts[i] + ps[i].dur }
  const ttfb = end('resp')
  const netMs = ps.filter((p) => p.net).reduce((n, p) => n + p.dur, 0)
  const sec = (ms: number) => (ms / 1000).toFixed(6)
  const fmt = (ms: number) => (ms < 10 ? +ms.toFixed(1) : Math.round(ms))

  const curl = `$ curl -o /dev/null -s -w 'dns: %{time_namelookup}s\\nconnect: %{time_connect}s\\ntls: %{time_appconnect}s\\nttfb: %{time_starttransfer}s\\ntotal: %{time_total}s\\n' https://shop.example.com/products/42
dns: ${sec(end('dns'))}s
connect: ${sec(end('tcp'))}s
tls: ${sec(end('tls'))}s
ttfb: ${sec(ttfb)}s
total: ${sec(end('xfer'))}s

# values are cumulative from the start of the transfer;
# curl does not fetch subresources or render.`

  return (
    <Scenario
      packets
      title="From URL to page: an end-to-end latency budget"
      intro={<>You type <code>https://shop.example.com/products/42</code>. Step through every hop, then change the toggles and watch the waterfall: most of the time is spent on <b>round trips</b>, not on your Go code, until the database gets slow.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Slider label="Client ↔ load balancer RTT" min={10} max={250} step={5} value={rtt} onChange={setRtt} format={(v) => `${v} ms`} />
            <Toggle label="DNS cached" checked={dnsCached} onChange={setDnsCached} />
            <Toggle label="Warm connection (keep-alive)" checked={warm} onChange={setWarm} />
          </ControlBar>
          <ControlBar>
            <Seg label="TLS" value={tls} onChange={setTls} options={[{ value: '1.3', label: '1.3' }, { value: '1.2', label: '1.2' }]} />
            <Seg label="Data" value={db} onChange={setDb} options={[{ value: 'cache', label: 'cache hit' }, { value: 'indexed', label: 'indexed query' }, { value: 'noindex', label: 'missing index' }]} />
          </ControlBar>
          <StepControls s={s} label="Request phases" />
        </div>
      }
      main={
        <>
          <ol className="grid grid-cols-2 gap-1.5 @xl:grid-cols-5" aria-label="Components on the path">
            {HOPS.map((hp) => (
              <li key={hp.id}><NodeBox kind={hp.kind} title={hp.title} sub={hp.sub} active={cur.who === hp.id} dim={cur.who !== hp.id} /></li>
            ))}
          </ol>
          <Narration title={`${s.index + 1}. ${cur.label} (${fmt(cur.dur)} ms)`}>{cur.note}</Narration>
          <div className="space-y-1 rounded-lg border border-line bg-surface p-2" role="group" aria-label="Latency waterfall">
            {ps.map((p, i) => (
              <div key={p.id} className={cx(i > s.index && 'opacity-40')}>
                <Bar start={starts[i]} width={p.dur} total={total} label={p.label} kind={p.kind} active={i === s.index} valueLabel={p.dur === 0 ? '0 ms (skipped)' : `${fmt(p.dur)} ms`} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">Time to first byte</div><div className="font-mono text-sm text-ink"><Num value={ttfb} format={(n) => String(fmt(n))} /> ms</div></div>
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">First paint</div><div className="font-mono text-sm text-ink"><Num value={total} format={(n) => String(fmt(n))} /> ms</div></div>
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">Network vs everything else</div><div className="font-mono text-sm text-ink">{Math.round((netMs / total) * 100)}% network</div></div>
          </div>
          {db === 'noindex' && <p className="text-xs text-ink-2"><Tag tone="warn">slow query</Tag> The server-side share jumped: fix the query (add an index) before adding servers.</p>}
        <ConfigPanel
          files={[
            { name: 'curl -w', lang: 'shell', code: curl, mark: [2, 3, 4, 5, 6], note: 'Numbers computed by this model for the current settings; real ones vary run to run.' },
            { name: 'handler.go', lang: 'go', code: GO_HANDLER, mark: GO_HANDLER.split('\n').flatMap((l, i) => (l.includes('WithTimeout') || l.includes('QueryRowContext') || l.includes('SetMaxOpenConns') ? [i + 1] : [])), note: 'Compiles with Go 1.27 (driver import omitted). The deadline bounds the DB step of the budget; the pool removes per-request DB handshakes.' },
          ]}
        />
              </>
      }
      legend={<KindLegend kinds={[{ kind: 'network', label: 'network setup' }, { kind: 'gate', label: 'TLS' }, { kind: 'req', label: 'request / response travel' }, { kind: 'control', label: 'compute' }, { kind: 'state', label: 'data store' }]} />}
      guide={[
        { try: 'Step through with the defaults (cold DNS, cold connection, TLS 1.3, indexed query).', observe: 'DNS, TCP and TLS together take longer than everything the server does.', why: 'A new HTTPS connection needs about 2 RTT before the request can even be sent.' },
        { try: <>Tick <b>DNS cached</b> and <b>Warm connection</b>.</>, observe: 'TTFB falls to about one RTT plus server time.', why: 'Connection reuse (keep-alive, HTTP/2) and caching remove whole round trips; this is why browsers and Go\'s http.Client pool connections.' },
        { try: <>Choose <b>TLS 1.2</b> on a cold connection with RTT 200 ms.</>, observe: 'An extra 200 ms before the request.', why: 'TLS 1.3 cut the full handshake from 2 RTT to 1.' },
        { try: <>Choose <b>missing index</b>.</>, observe: 'The database bar dominates the server side of the budget.', why: 'Once the network is optimized, server time matters: profile and index before scaling out.' },
      ]}
      assumptions={
        <ul>
          <li>All durations are illustrative. Each network leg costs RTT/2 one way; the load balancer to Go to database legs are inside one datacenter (about 0.5 ms round trip, folded into each step).</li>
          <li>The load balancer terminates TLS and keeps pooled connections to the Go servers; the Go server keeps a pool of database connections.</li>
          <li>The page body is 30 KB; initial congestion window 10 segments (RFC 6928). Subresources are fetched once in parallel over HTTP/2; JavaScript execution, images and fonts are ignored.</li>
          <li>Steps run strictly one after another; real browsers overlap some of them (e.g. preconnect, speculative parsing).</li>
        </ul>
      }
      docs={[
        { label: 'MDN: How browsers work', url: 'https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work' },
        { label: 'curl manual (--write-out variables)', url: 'https://curl.se/docs/manpage.html' },
        { label: 'Go net/http/httptrace: client-side timing hooks', url: 'https://pkg.go.dev/net/http/httptrace' },
        { label: 'Go database/sql', url: 'https://pkg.go.dev/database/sql' },
        { label: 'RFC 6928: Increasing TCP\'s initial window', url: 'https://www.rfc-editor.org/rfc/rfc6928' },
      ]}
    />
  )
}
