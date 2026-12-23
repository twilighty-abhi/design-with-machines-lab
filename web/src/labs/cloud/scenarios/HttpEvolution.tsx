/**
 * HTTP/1.1 vs HTTP/2 vs HTTP/3 — a page (index.html, then 5 subresources)
 * loaded over each protocol. A tiny deterministic simulator models one
 * shared server link (packets serialized at a fixed rate), handshake round
 * trips, request round trips, one optional lost packet with retransmission
 * after ~1 RTT, and in-order delivery: per TCP connection for HTTP/1.1 and
 * HTTP/2, per stream for HTTP/3 (QUIC).
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, Scenario, Seg, Slider, Tag, Toggle, cx, kindColor, noLig } from '../ui.tsx'

type Proto = 'h1' | 'h2' | 'h3'
const RES = [
  { name: 'index.html', letter: 'H', pkts: 3 },
  { name: 'style.css', letter: 'C', pkts: 3 },
  { name: 'app.js', letter: 'J', pkts: 4 },
  { name: 'logo.png', letter: 'P', pkts: 3 },
  { name: 'font.woff2', letter: 'F', pkts: 2 },
  { name: 'data.json', letter: 'D', pkts: 1 },
]
const TX = 10 // ms to put one packet on the shared link

interface Pkt { res: number; conn: number; sendT: number; arrive: number; delivered: number; lost: boolean; retxT?: number }
interface ResT { res: number; reqT: number; done: number; blocked: number; conn: number }
interface Sim { setup: number; res: ResT[]; pkts: Pkt[]; total: number; conns: number; extraHandshakes: number }

interface Stream { res: number; conn: number; readyAt: number; pkts: number; sent: number }

/** Send packets for streams over one shared server link, round-robin among ready streams. */
function run(streams: Stream[], h: number, rtt: number, lossAt: number, counter: { n: number }, out: Pkt[]) {
  let cursor = Math.min(...streams.map((s) => s.readyAt))
  const retx: { p: Pkt; readyAt: number }[] = []
  let last = -1
  for (;;) {
    const r = retx.find((x) => x.readyAt <= cursor)
    if (r) {
      r.p.retxT = cursor
      r.p.arrive = cursor + TX + h
      retx.splice(retx.indexOf(r), 1)
      cursor += TX
      continue
    }
    const ready = streams.filter((s) => s.readyAt <= cursor && s.sent < s.pkts)
    if (ready.length === 0) {
      const nexts = [...streams.filter((s) => s.sent < s.pkts).map((s) => s.readyAt), ...retx.map((x) => x.readyAt)]
      if (nexts.length === 0) break
      cursor = Math.max(cursor, Math.min(...nexts))
      continue
    }
    // round-robin: first ready stream after the last one served
    const pick = ready.find((s) => streams.indexOf(s) > last) ?? ready[0]
    last = streams.indexOf(pick)
    const lost = counter.n === lossAt
    counter.n++
    const p: Pkt = { res: pick.res, conn: pick.conn, sendT: cursor, arrive: lost ? Infinity : cursor + TX + h, delivered: 0, lost }
    if (lost) retx.push({ p, readyAt: cursor + rtt })
    out.push(p)
    pick.sent++
    cursor += TX
  }
}

function simulate(proto: Proto, rtt: number, loss: boolean, h1conns: 1 | 6): Sim {
  const h = rtt / 2
  const setup = proto === 'h3' ? rtt : 2 * rtt // QUIC: 1 RTT; TCP + TLS 1.3: 2 RTT
  const pkts: Pkt[] = []
  const counter = { n: 0 }
  const reqT: number[] = []
  const connOf: number[] = []
  // phase 1: index.html
  reqT[0] = setup
  connOf[0] = 0
  run([{ res: 0, conn: 0, readyAt: setup + h, pkts: RES[0].pkts, sent: 0 }], h, rtt, -1, counter, pkts)
  const htmlDone = Math.max(...pkts.filter((p) => p.res === 0).map((p) => p.arrive))
  counter.n = 0
  const lossAt = loss ? 1 : -1
  let extraHandshakes = 0
  if (proto === 'h1' && h1conns === 1) {
    let t = htmlDone
    for (let r = 1; r < RES.length; r++) {
      reqT[r] = t
      connOf[r] = 0
      const before = pkts.length
      run([{ res: r, conn: 0, readyAt: t + h, pkts: RES[r].pkts, sent: 0 }], h, rtt, lossAt, counter, pkts)
      const mine = pkts.slice(before)
      // in-order delivery on the one connection
      let prev = 0
      for (const p of mine) { p.delivered = Math.max(p.arrive, prev); prev = p.delivered }
      t = prev
    }
  } else {
    const streams: Stream[] = []
    for (let r = 1; r < RES.length; r++) {
      let readyAt = htmlDone + h
      let conn = 0
      if (proto === 'h1') {
        // browser opens up to 6 connections per origin; the first subresource reuses the warm one
        conn = r === 1 ? 0 : r - 1
        if (r > 1) { readyAt = htmlDone + setup + h; extraHandshakes++ }
      }
      reqT[r] = readyAt - h
      connOf[r] = conn
      streams.push({ res: r, conn, readyAt, pkts: RES[r].pkts, sent: 0 })
    }
    run(streams, h, rtt, lossAt, counter, pkts)
  }
  // delivery: TCP delivers in order per connection; QUIC per stream
  const keyOf = (p: Pkt) => (proto === 'h3' ? `s${p.res}` : `c${p.conn}`)
  const prevBy: Record<string, number> = {}
  for (const p of pkts) {
    if (p.delivered) { prevBy[keyOf(p)] = Math.max(prevBy[keyOf(p)] ?? 0, p.delivered); continue }
    const k = keyOf(p)
    p.delivered = Math.max(p.arrive, prevBy[k] ?? 0)
    prevBy[k] = p.delivered
  }
  const res: ResT[] = RES.map((_, r) => {
    const mine = pkts.filter((p) => p.res === r)
    return { res: r, reqT: reqT[r], conn: connOf[r], done: Math.max(...mine.map((p) => p.delivered)), blocked: mine.reduce((n, p) => n + (p.delivered - p.arrive), 0) }
  })
  return { setup, res, pkts, total: Math.max(...res.map((r) => r.done)), conns: proto === 'h1' ? (h1conns === 1 ? 1 : 1 + extraHandshakes) : 1, extraHandshakes }
}

const PROTO_LABEL: Record<Proto, string> = { h1: 'HTTP/1.1', h2: 'HTTP/2', h3: 'HTTP/3' }
const FRAMES = 40

export default function HttpEvolution() {
  const [proto, setProto] = useState<Proto>('h2')
  const [rtt, setRtt] = useState(60)
  const [loss, setLoss] = useState(false)
  const [h1conns, setH1conns] = useState<1 | 6>(1)
  const sims = useMemo(() => ({ h1: simulate('h1', rtt, loss, h1conns), h2: simulate('h2', rtt, loss, h1conns), h3: simulate('h3', rtt, loss, h1conns) }), [rtt, loss, h1conns])
  const sim = sims[proto]
  const span = Math.max(sims.h1.total, sims.h2.total, sims.h3.total) * 1.02
  const s = useStepper(FRAMES + 1, 300)
  const now = (s.index / FRAMES) * span
  const pct = (t: number) => `${(Math.min(t, span) / span) * 100}%`

  const lostPkt = sim.pkts.find((p) => p.lost)
  const blockedOthers = lostPkt ? sim.res.filter((r) => r.res !== lostPkt.res && r.blocked > 0).map((r) => RES[r.res].name) : []
  const story =
    proto === 'h1'
      ? h1conns === 1
        ? 'One keep-alive connection, one request at a time: each subresource waits for the previous response to finish (application-level head-of-line blocking) and pays a full round trip for its request.'
        : 'Browsers work around HTTP/1.1 by opening up to 6 connections per origin. Requests run in parallel, but every extra connection pays its own TCP + TLS handshake and its own congestion-control slow start.'
      : proto === 'h2'
        ? `All requests are multiplexed as streams on one TCP connection; frames interleave on the wire (H C J P F D…).${loss ? ` But TCP delivers bytes in order: while the lost packet is retransmitted, ${blockedOthers.length ? blockedOthers.join(', ') : 'other streams'} also wait although their data has arrived (TCP head-of-line blocking).` : ' Toggle packet loss to see its weakness.'}`
        : `QUIC runs over UDP and does its own reliability per stream, with TLS 1.3 built in (1-RTT setup).${loss ? ' The lost packet only delays the stream it belonged to; other streams are delivered as soon as they arrive.' : ''}`

  const commands = `# Which protocol does a site use?
$ curl -sI --http1.1 https://example.com/ -o /dev/null -w '%{http_version}\\n'
1.1
$ curl -sI --http2 https://example.com/ -o /dev/null -w '%{http_version}\\n'
2
# needs a curl built with HTTP/3 support:
$ curl -sI --http3-only https://example.com/ -o /dev/null -w '%{http_version}\\n'
3

# HTTP/3 is advertised by an Alt-Svc response header, e.g.
alt-svc: h3=":443"; ma=86400`

  return (
    <Scenario
      title="HTTP/1.1 → HTTP/2 → HTTP/3"
      intro={<>The same page (index.html, then five subresources it references) over three generations of HTTP. Same semantics (methods, status codes, headers: RFC 9110), different ways of putting messages on the wire.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Protocol" value={proto} onChange={setProto} options={[{ value: 'h1', label: 'HTTP/1.1' }, { value: 'h2', label: 'HTTP/2' }, { value: 'h3', label: 'HTTP/3' }]} />
            {proto === 'h1' && <Seg label="Connections" value={String(h1conns) as '1' | '6'} onChange={(v) => setH1conns(v === '6' ? 6 : 1)} options={[{ value: '1', label: '1 keep-alive' }, { value: '6', label: 'up to 6' }]} />}
          </ControlBar>
          <ControlBar>
            <Slider label="RTT" min={10} max={200} step={10} value={rtt} onChange={setRtt} format={(v) => `${v} ms`} />
            <Toggle label="Lose one packet (the 2nd subresource packet sent)" checked={loss} onChange={setLoss} />
          </ControlBar>
          <StepControls s={s} label="Timeline" />
        </div>
      }
      main={
        <>
          <Narration title={`${PROTO_LABEL[proto]}: page loaded at ${Math.round(sim.total)} ms`}>{story}</Narration>
          <div className="rounded-lg border border-line bg-surface p-2" role="group" aria-label={`${PROTO_LABEL[proto]} timeline at ${Math.round(now)} ms`}>
            <div className="mb-1 flex justify-between font-mono text-[10px] text-ink-3" style={noLig}>
              <span>0 ms</span><span>t = {Math.round(now)} ms</span><span>{Math.round(span)} ms</span>
            </div>
            <div className="space-y-1">
              <Row label={proto === 'h3' ? 'QUIC handshake' : 'TCP + TLS handshake'} sub={proto === 'h3' ? '1 RTT' : '2 RTT'}>
                <div className="absolute inset-y-1 rounded-sm border border-dashed" style={{ left: 0, width: pct(Math.min(sim.setup, now)), borderColor: kindColor.gate, background: 'color-mix(in oklab, var(--e-lock) 15%, transparent)' }} />
              </Row>
              {sim.res.map((r) => {
                const mine = sim.pkts.filter((p) => p.res === r.res)
                const started = now >= r.reqT
                const done = now >= r.done
                const status = done ? <Tag tone="ok">done {Math.round(r.done)} ms</Tag> : !started ? <Tag tone="muted">queued</Tag> : mine.some((p) => p.arrive <= now && p.delivered > now) ? <Tag tone="err" icon="⏸">blocked</Tag> : <Tag tone="info" icon="↓">loading</Tag>
                return (
                  <Row key={r.res} label={RES[r.res].name} sub={proto === 'h1' ? `conn ${r.conn + 1}` : proto === 'h2' ? `stream ${r.res * 2 + 1}` : `stream ${r.res * 4}`} status={status}>
                    {started && <div className="absolute inset-y-2 rounded-sm border border-line bg-surface-2" style={{ left: pct(r.reqT), width: `calc(${pct(Math.min(now, r.done))} - ${pct(r.reqT)})` }} />}
                    {mine.map((p, i) => {
                      const at = p.lost ? p.sendT + TX + rtt / 2 : p.arrive
                      const show = now >= at
                      if (!show) return null
                      const blocked = !p.lost && p.delivered > now
                      return (
                        <span key={i} title={p.lost ? 'lost packet' : blocked ? 'arrived, waiting for an earlier packet' : 'delivered'} className={cx('absolute top-0.5 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-sm border text-[9px] font-bold', p.lost ? 'border-err text-err' : blocked ? 'border-dashed text-ink' : 'text-white')} style={{ left: pct(at), background: p.lost ? 'var(--surface)' : blocked ? 'var(--surface)' : kindColor.req, borderColor: p.lost ? undefined : kindColor.req }}>
                          {p.lost ? '✕' : RES[r.res].letter}
                        </span>
                      )
                    })}
                    {mine.filter((p) => p.lost && p.retxT !== undefined && now >= p.arrive).map((p, i) => (
                      <span key={`r${i}`} title="retransmitted packet" className="absolute top-0.5 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-sm border-2 text-[9px] font-bold text-ink" style={{ left: pct(p.arrive), borderColor: kindColor.req, background: 'var(--surface)' }}>↻</span>
                    ))}
                  </Row>
                )
              })}
            </div>
            <div className="mt-2 font-mono text-[11px] text-ink-2" style={noLig} aria-label="Packet send order on the server link">
              <span className="text-ink-3">wire order: </span>
              {sim.pkts.map((p, i) => (
                <span key={i} className={cx('mr-0.5 inline-block w-4 text-center', p.lost && 'text-err line-through')}>{RES[p.res].letter}</span>
              ))}
            </div>
          </div>
          <table className="w-full text-left text-xs" aria-label="Comparison">
            <thead className="text-ink-3"><tr><th className="py-1 font-normal">protocol</th><th className="py-1 font-normal">transport</th><th className="py-1 font-normal">connections</th><th className="py-1 font-normal">page load</th><th className="py-1 font-normal">time stuck behind loss</th></tr></thead>
            <tbody className="font-mono" style={noLig}>
              {(['h1', 'h2', 'h3'] as Proto[]).map((p) => (
                <tr key={p} className={cx('border-t border-line/60', p === proto && 'font-semibold text-ink')}>
                  <td className="py-1">{p === proto && <span aria-hidden>▸ </span>}{PROTO_LABEL[p]}</td>
                  <td className="py-1">{p === 'h3' ? 'QUIC/UDP' : 'TCP + TLS'}</td>
                  <td className="py-1">{sims[p].conns}</td>
                  <td className="py-1">{Math.round(sims[p].total)} ms</td>
                  <td className="py-1">{Math.round(sims[p].res.filter((r) => r.res !== sims[p].pkts.find((x) => x.lost)?.res).reduce((n, r) => n + r.blocked, 0))} ms (other streams)</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="grid gap-3 @3xl:grid-cols-2">
          <div className="rounded-lg border border-line p-3 text-sm text-ink-2">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-3">On the wire</div>
            <ul className="ml-4 list-disc space-y-1">
              <li><b>HTTP/1.1</b> (RFC 9112): text messages; one outstanding request per connection in practice (pipelining is unused).</li>
              <li><b>HTTP/2</b> (RFC 9113): binary frames, many concurrent streams on one TCP connection, HPACK header compression.</li>
              <li><b>HTTP/3</b> (RFC 9114): HTTP/2-like streams mapped onto QUIC (RFC 9000) over UDP, with TLS 1.3 integrated (RFC 9001) and QPACK headers.</li>
            </ul>
            <p className="mt-2 text-xs">In Go, <code className="font-mono">net/http</code> serves HTTP/1.1 and HTTP/2 (negotiated over TLS with ALPN) out of the box; HTTP/3 is not part of its stable API as of Go 1.27.</p>
          </div>
          <ConfigPanel files={[{ name: 'curl', lang: 'shell', code: commands }]} />
        </div>
        </>
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'packet (letter = resource; dashed = arrived but blocked; ✕ lost; ↻ retransmitted)' }, { kind: 'gate', label: 'handshake' }]} />}
      guide={[
        { try: <>HTTP/1.1 with <b>1 keep-alive</b> connection: play the timeline.</>, observe: 'Subresources load strictly one after another; each costs at least one RTT.', why: 'Without pipelining, an HTTP/1.1 connection carries one request/response at a time: head-of-line blocking at the HTTP layer.' },
        { try: <>Switch to <b>up to 6</b> connections.</>, observe: 'Faster, but four extra handshakes appear before the parallel requests.', why: 'Domain sharding and many connections were the HTTP/1.1 workaround, at the cost of more handshakes and competing congestion controllers.' },
        { try: <>HTTP/2, then tick <b>Lose one packet</b>.</>, observe: 'Packets of other resources arrive but are shown dashed (blocked) until the retransmission arrives.', why: 'HTTP/2 removed HTTP-level HOL blocking, but TCP must deliver one ordered byte stream, so one loss stalls every stream.' },
        { try: <>HTTP/3 with the same loss.</>, observe: 'Only the resource whose packet was lost waits; the page also starts one RTT earlier.', why: 'QUIC tracks ordering per stream and combines the transport and TLS handshakes.' },
        { try: <>Raise RTT to 200 ms.</>, observe: 'The gap between protocols grows.', why: 'Protocol improvements mostly remove round trips; they matter most on high-latency mobile and long-distance links.' },
      ]}
      assumptions={
        <ul>
          <li>One server link shared by all connections, one packet per {TX} ms; each one-way trip is RTT/2. No congestion control, slow start, flow control or server think time.</li>
          <li>A lost packet is detected and resent one RTT after it was sent (roughly fast retransmit) and takes the next free slot on the link.</li>
          <li>HTTP/1.1 opens additional connections only when the subresources are requested; HTTP/2 and HTTP/3 send all five requests at once. Stream IDs shown follow each protocol's numbering (client-initiated: odd for HTTP/2, multiples of 4 for QUIC bidirectional streams).</li>
          <li>Handshakes: TCP (1 RTT) + TLS 1.3 (1 RTT) for HTTP/1.1 and HTTP/2; QUIC 1 RTT. Resumption and 0-RTT are not used.</li>
        </ul>
      }
      docs={[
        { label: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110' },
        { label: 'RFC 9112: HTTP/1.1', url: 'https://www.rfc-editor.org/rfc/rfc9112' },
        { label: 'RFC 9113: HTTP/2', url: 'https://www.rfc-editor.org/rfc/rfc9113' },
        { label: 'RFC 9114: HTTP/3', url: 'https://www.rfc-editor.org/rfc/rfc9114' },
        { label: 'RFC 9000: QUIC transport', url: 'https://www.rfc-editor.org/rfc/rfc9000' },
        { label: 'MDN: Evolution of HTTP', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Evolution_of_HTTP' },
        { label: 'curl manual', url: 'https://curl.se/docs/manpage.html' },
      ]}
    />
  )
}

function Row({ label, sub, status, children }: { label: string; sub?: string; status?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 @xl:grid-cols-[9rem_minmax(0,1fr)_7.5rem]">
      <div className="min-w-0 text-xs">
        <div className="truncate font-mono text-ink" style={noLig}>{label}</div>
        {sub && <div className="text-[10px] text-ink-3">{sub}</div>}
        <div className="@xl:hidden">{status}</div>
      </div>
      <div className="relative h-5 rounded bg-surface-2/60">{children}</div>
      <div className="hidden @xl:block">{status}</div>
    </div>
  )
}
