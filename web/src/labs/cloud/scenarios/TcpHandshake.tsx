/**
 * TCP connection lifecycle — three-way handshake with sequence numbers, a
 * request and a two-segment response with ACKs, optional loss of a segment
 * recovered by a retransmission timeout, then FIN teardown and TIME_WAIT.
 * Time is derived from the RTT slider (each one-way trip = RTT/2).
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, Num, Scenario, SeqDiagram, Slider, Tag, Toggle, type SeqMsg } from '../ui.tsx'

const C_ISN = 1000
const S_ISN = 5000
const REQ = 75
const SEG1 = 1448
const SEG2 = 552

interface Msg extends SeqMsg {
  t: number // ms when it arrives (or would)
  flags: string
  seq: number
  ack?: number
  len: number
  cState: string
  sState: string
  title: string
  body: string
  wait?: number
}

function build(rtt: number, lose: boolean): Msg[] {
  const h = rtt / 2
  const rto = Math.max(200, 3 * rtt)
  const m: Msg[] = []
  const at = (t: number, x: Omit<Msg, 't'>) => m.push({ ...x, t })
  at(h, { from: 0, to: 1, label: 'SYN', detail: `seq=${C_ISN}`, flags: 'S', seq: C_ISN, len: 0, cState: 'SYN_SENT', sState: 'SYN_RECEIVED', title: 'SYN: "I want to talk; my bytes start after 1000"', body: 'The client picks an initial sequence number (ISN) and sends SYN. The SYN itself consumes one sequence number.' })
  at(rtt, { from: 1, to: 0, label: 'SYN-ACK', detail: `seq=${S_ISN} ack=${C_ISN + 1}`, flags: 'S.', seq: S_ISN, ack: C_ISN + 1, len: 0, cState: 'ESTABLISHED', sState: 'SYN_RECEIVED', title: 'SYN-ACK: "got it; my bytes start after 5000"', body: `The server acknowledges ${C_ISN + 1} (the next byte it expects) and sends its own ISN. After 1 RTT (${rtt} ms) the client knows the path works both ways.` })
  at(rtt + h, { from: 0, to: 1, label: 'ACK', detail: `seq=${C_ISN + 1} ack=${S_ISN + 1}`, flags: '.', seq: C_ISN + 1, ack: S_ISN + 1, len: 0, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'ACK: handshake complete', body: 'Both sides now agree on both sequence spaces. The client is allowed to send data together with (or right after) this ACK, so the handshake costs 1 RTT before the request.' })
  at(rtt + h, { from: 0, to: 1, label: `GET / (${REQ} B)`, detail: `seq=${C_ISN + 1}:${C_ISN + 1 + REQ} ack=${S_ISN + 1}`, flags: 'P.', seq: C_ISN + 1, ack: S_ISN + 1, len: REQ, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Data: the HTTP request', body: `The request occupies sequence numbers ${C_ISN + 1}–${C_ISN + REQ}. Sequence numbers count bytes, not packets.` })
  at(2 * rtt, { from: 1, to: 0, label: `200 OK part 1 (${SEG1} B)`, detail: `seq=${S_ISN + 1}:${S_ISN + 1 + SEG1} ack=${C_ISN + 1 + REQ}`, flags: '.', seq: S_ISN + 1, ack: C_ISN + 1 + REQ, len: SEG1, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Response, first segment', body: `The response is larger than one segment (MSS ${SEG1} B with timestamps), so TCP splits it. This segment also acknowledges the request (ack=${C_ISN + 1 + REQ}).` })
  const s2 = S_ISN + 1 + SEG1
  if (lose) {
    m.push({ from: 1, to: 0, label: `part 2 (${SEG2} B)`, detail: `seq=${s2}:${s2 + SEG2}`, lost: true, t: 2 * rtt, flags: 'P.', seq: s2, ack: C_ISN + 1 + REQ, len: SEG2, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Second segment lost', body: 'A router drops the second segment (congestion or a bad link). Nothing tells the server directly.' })
    at(2 * rtt + h, { from: 0, to: 1, label: 'ACK', detail: `ack=${s2}`, flags: '.', seq: C_ISN + 1 + REQ, ack: s2, len: 0, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Client ACKs what it has', body: `The client acknowledges up to ${s2}. It cannot ACK bytes it never received; this was the last segment, so there are no later segments to trigger duplicate ACKs and fast retransmit.` })
    at(rtt + h + rto, { from: 1, to: 1, note: true, label: `retransmission timer fires`, detail: `RTO ≈ ${rto} ms`, flags: '', seq: 0, len: 0, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Retransmission timeout (RTO)', body: `The server waited for an ACK covering seq ${s2 + SEG2} and none came. After the RTO (here max(200 ms, 3 × RTT) = ${rto} ms) it resends. The page waits the whole time.`, kind: 'gate' })
    at(2 * rtt + rto, { from: 1, to: 0, label: `part 2 again (${SEG2} B)`, detail: `seq=${s2}:${s2 + SEG2} (retransmit)`, flags: 'P.', seq: s2, ack: C_ISN + 1 + REQ, len: SEG2, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Retransmitted segment arrives', body: 'Same sequence numbers as the lost one. The receiver can now hand all bytes, in order, to the application.' })
  } else {
    at(2 * rtt, { from: 1, to: 0, label: `200 OK part 2 (${SEG2} B)`, detail: `seq=${s2}:${s2 + SEG2}`, flags: 'P.', seq: s2, ack: C_ISN + 1 + REQ, len: SEG2, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Response, second segment', body: 'Sent right behind the first (no need to wait for an ACK: the congestion window allows several segments in flight).' })
  }
  const sEnd = s2 + SEG2
  const done = lose ? 2 * rtt + rto : 2 * rtt
  at(done + h, { from: 0, to: 1, label: 'ACK', detail: `ack=${sEnd}`, flags: '.', seq: C_ISN + 1 + REQ, ack: sEnd, len: 0, cState: 'ESTABLISHED', sState: 'ESTABLISHED', title: 'Client ACKs the whole response', body: `ack=${sEnd}: every response byte arrived. Time to first byte was ${2 * rtt} ms (1 RTT handshake + 1 RTT request/response)${lose ? ', and the full response took an extra RTO' : ''}.` })
  at(done + h, { from: 0, to: 1, label: 'FIN', detail: `seq=${C_ISN + 1 + REQ} ack=${sEnd}`, flags: 'F.', seq: C_ISN + 1 + REQ, ack: sEnd, len: 0, cState: 'FIN_WAIT_1', sState: 'CLOSE_WAIT', title: 'FIN: client is done sending', body: 'Either side may close first. FIN, like SYN, consumes one sequence number. The connection is now half-closed.' })
  at(done + rtt, { from: 1, to: 0, label: 'ACK', detail: `ack=${C_ISN + 2 + REQ}`, flags: '.', seq: sEnd, ack: C_ISN + 2 + REQ, len: 0, cState: 'FIN_WAIT_2', sState: 'CLOSE_WAIT', title: 'Server ACKs the FIN', body: 'The server may still send data in CLOSE_WAIT until its application calls close().' })
  at(done + rtt, { from: 1, to: 0, label: 'FIN', detail: `seq=${sEnd} ack=${C_ISN + 2 + REQ}`, flags: 'F.', seq: sEnd, ack: C_ISN + 2 + REQ, len: 0, cState: 'TIME_WAIT', sState: 'LAST_ACK', title: 'Server FIN', body: 'The server closes its side too. (In practice the ACK and FIN are often combined into one segment.)' })
  at(done + rtt + h, { from: 0, to: 1, label: 'ACK', detail: `ack=${sEnd + 1}`, flags: '.', seq: C_ISN + 2 + REQ, ack: sEnd + 1, len: 0, cState: 'TIME_WAIT', sState: 'CLOSED', title: 'Final ACK → TIME_WAIT', body: 'The side that closed first waits in TIME_WAIT (2×MSL; 60 s on Linux) so a lost final ACK can be re-sent and stray old segments die out. Lots of short-lived outgoing connections pile up TIME_WAIT sockets: reuse connections (keep-alive, pools) instead.' })
  return m
}

function tcpdumpLine(x: Msg) {
  const dir = x.from === 0 ? '192.168.1.20.51514 > 203.0.113.10.80' : '203.0.113.10.80 > 192.168.1.20.51514'
  const seq = x.len > 0 ? `seq ${x.seq}:${x.seq + x.len}` : x.flags.includes('S') || x.flags.includes('F') ? `seq ${x.seq}` : ''
  const parts = [`Flags [${x.flags}]`, seq, x.ack ? `ack ${x.ack}` : '', `length ${x.len}`].filter(Boolean)
  return `IP ${dir}: ${parts.join(', ')}`
}

export default function TcpHandshake() {
  const [rtt, setRtt] = useState(80)
  const [lose, setLose] = useState(false)
  const msgs = useMemo(() => build(rtt, lose), [rtt, lose])
  const s = useStepper(msgs.length, 1500)
  const cur = msgs[Math.min(s.index, msgs.length - 1)]
  const dump = msgs
    .slice(0, s.index + 1)
    .filter((x) => !x.note)
    .map((x) => (x.lost ? `# (lost in the network, never captured at the client)` : tcpdumpLine(x)))
    .join('\n')
  const terminal = `$ sudo tcpdump -nn -S -i eth0 'host 203.0.113.10 and tcp port 80'
${dump}

$ ss -tan state time-wait '( dport = :80 )'
${cur.cState === 'TIME_WAIT' && s.index === msgs.length - 1 ? 'Recv-Q Send-Q Local Address:Port   Peer Address:Port\n0      0      192.168.1.20:51514  203.0.113.10:80' : '(empty)'}`

  const total = msgs[msgs.length - 1].t
  const stateTag = (st: string) => (
    <Tag tone={st === 'ESTABLISHED' ? 'ok' : st === 'CLOSED' ? 'muted' : 'warn'} icon={st === 'ESTABLISHED' ? '⇄' : st === 'CLOSED' ? '○' : '…'}>{st}</Tag>
  )
  return (
    <Scenario
      title="TCP: handshake, data, loss and teardown"
      intro={<>Watch sequence and acknowledgement numbers as a client fetches a page over one TCP connection. Change the round-trip time or drop a segment and see what it costs.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Slider label="Round-trip time (RTT)" min={2} max={300} value={rtt} onChange={setRtt} format={(v) => `${v} ms`} />
            <Toggle label="Lose the second response segment" checked={lose} onChange={setLose} />
          </ControlBar>
          <StepControls s={s} label="Packet steps" />
        </div>
      }
      main={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <span>client {stateTag(cur.cState)}</span>
            <span>server {stateTag(cur.sState)}</span>
            <span className="ml-auto font-mono">t ≈ <Num value={cur.t} /> ms</span>
          </div>
          <Narration title={cur.title}>{cur.body}</Narration>
          <SeqDiagram actors={['client :51514', 'server :80']} msgs={msgs} upto={s.index} ariaLabel={`TCP sequence diagram, showing ${s.index + 1} of ${msgs.length} packets`} rowH={36} />
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">Handshake cost</div><div className="font-mono text-sm text-ink"><Num value={rtt} /> ms (1 RTT)</div></div>
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">Time to first byte</div><div className="font-mono text-sm text-ink"><Num value={2 * rtt} /> ms (2 RTT)</div></div>
            <div className="rounded-md border border-line p-2"><div className="text-ink-3">Response complete</div><div className="font-mono text-sm text-ink"><Num value={lose ? 2 * rtt + Math.max(200, 3 * rtt) : 2 * rtt} /> ms{lose ? ' (incl. RTO)' : ''}</div></div>
          </div>
          <p className="text-[11px] text-ink-3">Whole exchange including teardown: ≈ {Math.round(total)} ms. Sequence numbers start at 1000/5000 for readability; real ISNs are random 32-bit values.</p>
        </>
      }
      side={<ConfigPanel files={[{ name: 'terminal', lang: 'shell', code: terminal, note: 'Lines reconstructed from the model (options and window fields omitted). -S prints absolute sequence numbers.' }]} />}
      legend={<KindLegend kinds={[{ kind: 'req', label: 'segment (arrow)' }, { kind: 'gate', label: 'timer (dashed note)' }]} />}
      guide={[
        { try: 'Step through the first three packets.', observe: 'Each side ACKs the other\'s ISN + 1.', why: 'SYN consumes one sequence number. The handshake synchronizes both byte counters and proves the path works both ways: 1 RTT before any data.' },
        { try: 'Drag RTT from 10 ms to 300 ms.', observe: 'Time to first byte is always 2 × RTT, however fast the server is.', why: 'Round trips, not bandwidth, dominate small requests. Reusing connections (keep-alive, pools) skips the handshake RTT.' },
        { try: 'Tick "Lose the second response segment" and step to the end.', observe: 'The response finishes an RTO later; the retransmission has the same sequence numbers.', why: 'TCP guarantees ordered, reliable bytes by retransmitting. Losing the last segment is worst: no later segments trigger fast retransmit, so it waits for the timer.' },
        { try: 'Step through the teardown.', observe: 'The client ends in TIME_WAIT; `ss` lists the socket.', why: 'The closer waits 2×MSL so a lost final ACK can be retransmitted. Servers that open many outbound connections should pool them.' },
      ]}
      assumptions={
        <ul>
          <li>Each packet takes exactly RTT/2; real networks add queueing jitter. Server processing time is zero.</li>
          <li>RTO uses the RFC 6298 formula after one sample (SRTT + 4·RTTVAR = 3·RTT) with Linux's 200 ms minimum. RFC 6298 recommends a 1 s minimum; Linux uses 200 ms. Fast retransmit, SACK and tail loss probes are not modelled.</li>
          <li>MSS 1448 bytes (1500 MTU − 20 IP − 32 TCP with timestamps). Window, options and congestion control are omitted.</li>
          <li>TIME_WAIT on Linux is a fixed 60 s (TCP_TIMEWAIT_LEN).</li>
        </ul>
      }
      docs={[
        { label: 'RFC 9293: TCP (handshake, state machine)', url: 'https://www.rfc-editor.org/rfc/rfc9293' },
        { label: 'RFC 6298: Computing TCP\'s retransmission timer', url: 'https://www.rfc-editor.org/rfc/rfc6298' },
        { label: 'tcp(7): Linux TCP', url: 'https://man7.org/linux/man-pages/man7/tcp.7.html' },
        { label: 'ss(8)', url: 'https://man7.org/linux/man-pages/man8/ss.8.html' },
        { label: 'tcpdump(1)', url: 'https://www.tcpdump.org/manpages/tcpdump.1.html' },
      ]}
    />
  )
}
