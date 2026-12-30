/**
 * Layers & encapsulation — an HTTP GET is wrapped in a TCP segment, an IPv4
 * packet and an Ethernet frame on the way down, rewritten hop by hop at the
 * router, and unwrapped on the way up at the server.
 */
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, KindLegend, Narration, Scenario, Tag, cx, kindColor, kindGlyph, noLig, type Kind } from '../ui.tsx'

const HTTP_REQ = 'GET / HTTP/1.1\r\nHost: example.com\r\nUser-Agent: curl/8.11.1\r\nAccept: */*\r\n\r\n'
const PAYLOAD = HTTP_REQ.length // 75 bytes
const TCP_H = 32 // 20 + 12 bytes of timestamp options (Linux default)
const IP_H = 20
const ETH_H = 14
const FCS = 4

const CLIENT_MAC = '02:00:00:00:00:14'
const ROUTER_MAC = '02:00:00:00:00:01'
const ROUTER_WAN_MAC = '02:00:00:00:01:01'
const ISP_MAC = '02:00:00:00:01:fe'

type Hdr = 'eth' | 'ip' | 'tcp' | 'http' | 'fcs'
interface Layer { n: string; osi: string; tcpip: string; unit: string; hdr?: Hdr }
const LAYERS: Layer[] = [
  { n: '7', osi: 'Application', tcpip: 'Application', unit: 'message', hdr: 'http' },
  { n: '4', osi: 'Transport', tcpip: 'Transport (TCP)', unit: 'segment', hdr: 'tcp' },
  { n: '3', osi: 'Network', tcpip: 'Internet (IP)', unit: 'packet', hdr: 'ip' },
  { n: '2', osi: 'Data link', tcpip: 'Link (Ethernet)', unit: 'frame', hdr: 'eth' },
  { n: '1', osi: 'Physical', tcpip: 'Link (Ethernet)', unit: 'bits' },
]
const hdrKind: Record<Hdr, Kind> = { http: 'req', tcp: 'network', ip: 'var', eth: 'state', fcs: 'state' }

interface Step {
  where: 'client' | 'router' | 'server'
  layer: number // index into LAYERS; -1 none
  dir: 'down' | 'up' | 'hop'
  stack: Hdr[]
  title: string
  body: string
  fields: [string, string][]
  ttl?: number
  srcIp?: string
}

const STEPS: Step[] = [
  { where: 'client', layer: 0, dir: 'down', stack: ['http'], title: 'Application: the HTTP request', body: `curl writes ${PAYLOAD} bytes of HTTP/1.1 text to a connected TCP socket. HTTP does not know about packets, addresses or MACs.`, fields: [['request line', 'GET / HTTP/1.1'], ['Host', 'example.com'], ['size', `${PAYLOAD} B`]] },
  { where: 'client', layer: 1, dir: 'down', stack: ['tcp', 'http'], title: 'Transport: TCP adds ports and sequence numbers', body: 'The kernel puts the bytes in a TCP segment. Ports identify the conversation (which socket), sequence numbers let the receiver order bytes and acknowledge them.', fields: [['src port', '51514 (ephemeral)'], ['dst port', '80'], ['flags', 'PSH, ACK'], ['header', `${TCP_H} B (20 + timestamp options)`]] },
  { where: 'client', layer: 2, dir: 'down', stack: ['ip', 'tcp', 'http'], title: 'Network: IP adds end-to-end addresses', body: 'IP addresses identify the two hosts end to end. TTL limits how many routers the packet may cross; protocol 6 says "the payload is TCP".', fields: [['src IP', '192.168.1.20'], ['dst IP', '203.0.113.10'], ['TTL', '64'], ['protocol', '6 (TCP)'], ['header', `${IP_H} B`]], ttl: 64, srcIp: '192.168.1.20' },
  { where: 'client', layer: 3, dir: 'down', stack: ['eth', 'ip', 'tcp', 'http', 'fcs'], title: 'Link: Ethernet frame to the next hop', body: 'The destination MAC is the default gateway (home router), not the server: MAC addresses only matter on one link. ARP mapped the gateway IP to this MAC. The trailer (FCS) is a CRC to detect corruption.', fields: [['dst MAC', `${ROUTER_MAC} (router)`], ['src MAC', CLIENT_MAC], ['EtherType', '0x0800 (IPv4)'], ['header + FCS', `${ETH_H} + ${FCS} B`]], ttl: 64, srcIp: '192.168.1.20' },
  { where: 'client', layer: 4, dir: 'down', stack: ['eth', 'ip', 'tcp', 'http', 'fcs'], title: 'Physical: bits on the wire', body: `The NIC transmits ${ETH_H + IP_H + TCP_H + PAYLOAD + FCS} bytes as signals (plus preamble). Headers are ${ETH_H + IP_H + TCP_H + FCS} of them: ${Math.round(((ETH_H + IP_H + TCP_H + FCS) / (ETH_H + IP_H + TCP_H + PAYLOAD + FCS)) * 100)}% overhead for this small request.`, fields: [['frame', `${ETH_H + IP_H + TCP_H + PAYLOAD + FCS} B`]], ttl: 64, srcIp: '192.168.1.20' },
  { where: 'router', layer: 2, dir: 'hop', stack: ['ip', 'tcp', 'http'], title: 'Router: strip the frame, route the packet', body: 'The router checks the FCS, removes the Ethernet header, looks up 203.0.113.10 in its routing table, decrements TTL and recomputes the IP header checksum. TCP and HTTP are untouched (a router works at layer 3).', fields: [['TTL', '64 → 63'], ['route', '0.0.0.0/0 via ISP']], ttl: 63, srcIp: '192.168.1.20' },
  { where: 'router', layer: 3, dir: 'hop', stack: ['eth', 'ip', 'tcp', 'http', 'fcs'], title: 'Router: NAT and a new frame', body: 'A home router also does NAT: it rewrites the private source address (and often the port) to its public address and remembers the mapping. It then wraps the packet in a new frame with new MACs for the next link. This repeats at every hop.', fields: [['src IP', '192.168.1.20 → 198.51.100.7 (NAT)'], ['dst MAC', `${ISP_MAC} (ISP)`], ['src MAC', ROUTER_WAN_MAC]], ttl: 63, srcIp: '198.51.100.7' },
  { where: 'server', layer: 3, dir: 'up', stack: ['ip', 'tcp', 'http'], title: 'Server link layer: frame removed', body: 'Many hops later the server NIC receives a frame addressed to its MAC, verifies the FCS and hands the IP packet to the kernel.', fields: [['EtherType', '0x0800 → IPv4']], ttl: 52, srcIp: '198.51.100.7' },
  { where: 'server', layer: 2, dir: 'up', stack: ['tcp', 'http'], title: 'Server network layer: IP header removed', body: 'Destination IP matches this host. Protocol 6 means: give the payload to TCP.', fields: [['dst IP', '203.0.113.10 = me'], ['protocol', '6 → TCP']], ttl: 52, srcIp: '198.51.100.7' },
  { where: 'server', layer: 1, dir: 'up', stack: ['http'], title: 'Server transport layer: TCP header removed', body: 'TCP finds the socket by (src IP, src port, dst IP, dst port), puts the bytes in order, sends an ACK, and makes them readable on the socket.', fields: [['4-tuple', '198.51.100.7:40211 → 203.0.113.10:80'], ['ACK', 'sent back to client']], ttl: 52, srcIp: '198.51.100.7' },
  { where: 'server', layer: 0, dir: 'up', stack: ['http'], title: 'Server application: net/http parses the request', body: 'The Go server reads the bytes from the connection, parses the request line and headers, and calls your handler. Only now does "GET /" mean anything.', fields: [['r.Method', 'GET'], ['r.URL.Path', '/'], ['r.Host', 'example.com']], ttl: 52, srcIp: '198.51.100.7' },
]

const HDR_INFO: Record<Hdr, { label: string; size: number }> = {
  eth: { label: 'Ethernet', size: ETH_H },
  ip: { label: 'IPv4', size: IP_H },
  tcp: { label: 'TCP', size: TCP_H },
  http: { label: 'HTTP payload', size: PAYLOAD },
  fcs: { label: 'FCS', size: FCS },
}

export default function OsiLayers() {
  const s = useStepper(STEPS.length, 2200)
  const st = STEPS[s.index]
  const total = st.stack.reduce((n, h) => n + HDR_INFO[h].size, 0)
  const tcpdump = `# capture on the client (absolute seq numbers with -S, link headers with -e)
$ sudo tcpdump -nn -e -S -i eth0 'tcp port 80'
12:00:00.000123 ${CLIENT_MAC} > ${ROUTER_MAC}, ethertype IPv4 (0x0800), length ${ETH_H + IP_H + TCP_H + PAYLOAD}: 192.168.1.20.51514 > 203.0.113.10.80: Flags [P.], seq 1001:${1001 + PAYLOAD}, ack 5001, win 502, options [nop,nop,TS val 3101 ecr 9100], length ${PAYLOAD}: HTTP: GET / HTTP/1.1

# tcpdump "length" on the frame excludes the 4-byte FCS;
# the final "length ${PAYLOAD}" is the TCP payload.

# see the layers yourself
$ ip addr          # your IP addresses (layer 3) and MACs (layer 2)
$ ip route         # default gateway = where frames to other networks go
$ ip neigh         # ARP cache: IP -> MAC on this link`

  return (
    <Scenario
      title="Layers & encapsulation: one HTTP request on the wire"
      intro={<>Each layer wraps the data from the layer above with its own header and hands it down. Receivers unwrap in reverse. Routers in between only open the envelope down to the IP layer.</>}
      controls={<StepControls s={s} label="Encapsulation steps" />}
      main={
        <>
          <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Path">
            {(['client', 'router', 'server'] as const).map((w, i) => (
              <li key={w} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden className="text-ink-3">→</span>}
                <span className={cx('rounded-md border px-2 py-0.5', st.where === w ? 'border-accent bg-accent-soft font-semibold text-ink' : 'border-line text-ink-3')}>
                  {w === 'client' ? 'client 192.168.1.20' : w === 'router' ? 'home router (NAT)' : 'server 203.0.113.10'}
                  {st.where === w && <span className="sr-only"> (current)</span>}
                </span>
              </li>
            ))}
            <li className="ml-auto"><Tag tone="info" icon={st.dir === 'down' ? '↓' : st.dir === 'up' ? '↑' : '↔'}>{st.dir === 'down' ? 'sending: wrap' : st.dir === 'up' ? 'receiving: unwrap' : 'forwarding'}</Tag></li>
          </ol>
          <Narration title={st.title}>{st.body}</Narration>
          <div className="grid gap-2 @xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
            <ol className="space-y-1" aria-label="Layers">
              {LAYERS.map((l, i) => {
                const cur = i === st.layer
                return (
                  <li key={l.osi} className={cx('rounded-md border px-2 py-1 text-xs', cur ? 'border-accent bg-accent-soft text-ink' : 'border-line text-ink-2')}>
                    <span className="font-mono text-ink-3">L{l.n}</span> <b>{l.osi}</b>
                    <span className="block text-[11px] text-ink-3">TCP/IP: {l.tcpip} · unit: {l.unit}</span>
                    {cur && <span className="sr-only"> (current layer)</span>}
                  </li>
                )
              })}
            </ol>
            <div className="space-y-2">
              <div className="text-xs text-ink-3">What is on the wire now ({total} bytes):</div>
              <div className="flex min-h-12 flex-wrap items-stretch overflow-hidden rounded-md border border-line" role="list" aria-label="Packet bytes from first to last">
                {st.stack.map((h) => (
                  <div
                    key={h}
                    role="listitem"
                    className="flex min-w-14 flex-col justify-center border-r border-line px-1.5 py-1 text-[11px] transition-[flex-grow] duration-300 last:border-r-0"
                    style={{ flexGrow: Math.max(HDR_INFO[h].size, 8), background: `color-mix(in oklab, ${kindColor[hdrKind[h]]} 18%, transparent)`, borderLeft: `3px solid ${kindColor[hdrKind[h]]}` }}
                  >
                    <span className="font-semibold text-ink"><span aria-hidden>{kindGlyph[hdrKind[h]]} </span>{HDR_INFO[h].label}</span>
                    <span className="font-mono text-ink-3">{HDR_INFO[h].size} B</span>
                  </div>
                ))}
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-md border border-line bg-surface-2/40 p-2 font-mono text-[12px]" style={noLig}>
                {st.fields.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-ink-3">{k}</dt>
                    <dd className="break-words text-ink">{v}</dd>
                  </div>
                ))}
                {st.ttl !== undefined && (
                  <div className="contents">
                    <dt className="text-ink-3">IP TTL now</dt>
                    <dd className="text-ink">{st.ttl}</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </>
      }
      side={
        <ConfigPanel
          files={[
            { name: 'tcpdump', lang: 'shell', code: tcpdump, mark: [3], note: 'Output line reconstructed for this example; MACs and addresses are documentation values.' },
            { name: 'request.txt', lang: 'http', code: HTTP_REQ.replace(/\r\n/g, '\\r\\n\n'), note: `Exactly ${PAYLOAD} bytes: lines end in CRLF (\\r\\n), and an empty line ends the headers.` },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'HTTP (application data)' }, { kind: 'network', label: 'TCP header' }, { kind: 'var', label: 'IP header' }, { kind: 'state', label: 'Ethernet header / FCS' }]} />}
      guide={[
        { try: 'Step through the first five steps.', observe: 'Each layer adds a header in front; the payload never changes.', why: 'Layering lets each protocol solve one problem: HTTP semantics, TCP reliable ordered bytes, IP host-to-host routing, Ethernet one link.' },
        { try: 'Compare the destination MAC at step 4 with the destination IP.', observe: 'The MAC is the router, the IP is the server.', why: 'MACs are per-link; IP addresses are end-to-end. Every hop builds a new frame.' },
        { try: 'Watch TTL and the source IP at the router steps.', observe: 'TTL drops by 1 per router; NAT rewrites the source address.', why: 'TTL stops routing loops; NAT lets many private hosts share one public IPv4 address. The server sees the router\'s public IP, not yours.' },
        { try: 'Look at the frame size on the physical step.', observe: `${ETH_H + IP_H + TCP_H + FCS} of ${ETH_H + IP_H + TCP_H + PAYLOAD + FCS} bytes are headers.`, why: 'Small messages are dominated by header overhead, one reason protocols batch and why HTTP/2 compresses headers.' },
      ]}
      assumptions={
        <ul>
          <li>Plain HTTP on port 80 for clarity. With HTTPS, a TLS record layer sits between HTTP and TCP and the HTTP bytes are encrypted.</li>
          <li>The OSI model has 7 layers; the Internet (TCP/IP) model has 4. OSI layers 5–6 (session, presentation) have no separate header here.</li>
          <li>IPv4 without options (20-byte header). TCP with the Linux-default timestamp option (32-byte header). Ethernet II without VLAN tag; preamble and inter-frame gap are not shown.</li>
          <li>Addresses are from documentation ranges (RFC 5737) and private ranges; the 11 hops between router and server are collapsed (TTL 63 → 52).</li>
          <li>NIC offloads (checksum, segmentation) are ignored.</li>
        </ul>
      }
      docs={[
        { label: 'RFC 1122: Requirements for Internet Hosts (layering)', url: 'https://www.rfc-editor.org/rfc/rfc1122' },
        { label: 'RFC 791: Internet Protocol', url: 'https://www.rfc-editor.org/rfc/rfc791' },
        { label: 'RFC 9293: Transmission Control Protocol', url: 'https://www.rfc-editor.org/rfc/rfc9293' },
        { label: 'RFC 9112: HTTP/1.1 message syntax', url: 'https://www.rfc-editor.org/rfc/rfc9112' },
        { label: 'tcpdump(1)', url: 'https://www.tcpdump.org/manpages/tcpdump.1.html' },
      ]}
    />
  )
}
