/**
 * Container networking — Linux bridges, veth pairs, Docker's embedded DNS on
 * user-defined networks, port publishing (DNAT) and outbound masquerading
 * (SNAT). Each flow is a list of hops derived from the toggles; the stepper
 * walks a packet through them and shows how its addresses are rewritten.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Tag, Toggle, cx, noLig, type Tone } from '../ui.tsx'

type Flow = 'by-name' | 'default-bridge' | 'publish' | 'egress'
type NodeId = 'client' | 'internet' | 'eth0' | 'nat' | 'docker0' | 'br' | 'legacy' | 'api' | 'db' | 'dns' | 'veth-l' | 'veth-a' | 'veth-d' | 'proxy'
interface Hop {
  at: NodeId[]
  title: string
  text: string
  packet?: { src: string; dst: string; proto: string; changed?: 'src' | 'dst' }
  tone?: Tone
}

const IP = { host: '192.168.1.10', client: '203.0.113.7', api: '172.18.0.2', db: '172.18.0.3', legacy: '172.17.0.2', legacy2: '172.18.0.4', remote: '198.51.100.20' }

function hops(flow: Flow, o: { published: boolean; localhostOnly: boolean; connected: boolean }): Hop[] {
  switch (flow) {
    case 'by-name':
      return [
        { at: ['api'], title: 'api calls db:5432', text: 'The Go code dials "db:5432". Before any packet can go to db, the name must become an IP.' },
        { at: ['api', 'dns'], title: 'DNS query to 127.0.0.11', text: 'On a user-defined network, /etc/resolv.conf points at Docker\'s embedded DNS server (127.0.0.11, served by dockerd via a rule in the container\'s namespace).', packet: { src: `${IP.api}:53421`, dst: '127.0.0.11:53', proto: 'UDP  A? db' } },
        { at: ['dns'], title: 'Answer: db → 172.18.0.3', text: 'Docker knows every container\'s name (and --network-alias) on this network and answers with its IP. Names outside the network are forwarded to the host\'s resolvers.', tone: 'ok' },
        { at: ['api', 'veth-a'], title: 'Out through the veth pair', text: 'api\'s eth0 is one end of a veth pair; the other end (vethXXXX) lives in the host namespace, plugged into the bridge.', packet: { src: `${IP.api}:41522`, dst: `${IP.db}:5432`, proto: 'TCP SYN' } },
        { at: ['br'], title: 'The bridge switches it', text: 'br-appnet is a virtual layer-2 switch. It learned db\'s MAC on veth-d and forwards the frame there. No NAT: container-to-container traffic keeps its real IPs.', packet: { src: `${IP.api}:41522`, dst: `${IP.db}:5432`, proto: 'TCP SYN' } },
        { at: ['veth-d', 'db'], title: 'Delivered to db', text: 'db (Postgres) is listening on 5432 inside its own network namespace and answers SYN-ACK back the same way.', packet: { src: `${IP.db}:5432`, dst: `${IP.api}:41522`, proto: 'TCP SYN-ACK' }, tone: 'ok' },
      ]
    case 'default-bridge':
      if (o.connected)
        return [
          { at: ['legacy'], title: 'legacy also joined appnet', text: 'docker network connect added a second interface (eth1, 172.18.0.4) to legacy, attached to br-appnet.' },
          { at: ['legacy', 'dns'], title: 'Name lookup now works', text: 'Because legacy is on a user-defined network, Docker\'s embedded DNS resolves "db".', packet: { src: `${IP.legacy2}:50112`, dst: '127.0.0.11:53', proto: 'UDP  A? db' }, tone: 'ok' },
          { at: ['legacy', 'br', 'db'], title: 'Connected via br-appnet', text: 'The SYN leaves on eth1 and is switched by br-appnet to db.', packet: { src: `${IP.legacy2}:50112`, dst: `${IP.db}:5432`, proto: 'TCP SYN' }, tone: 'ok' },
        ]
      return [
        { at: ['legacy'], title: 'legacy (default bridge) calls db:5432', text: 'legacy was started without --network, so it is on the default "bridge" network (docker0).' },
        { at: ['legacy'], title: 'lookup db: no such host', text: 'The default bridge has no name-based DNS between containers: resolv.conf is copied from the host, which has never heard of "db". (The old --link flag is deprecated.)', tone: 'err' },
        { at: ['legacy', 'docker0'], title: 'Even by IP it is blocked', text: 'Dialing 172.18.0.3 directly goes out via docker0, but Docker\'s firewall rules drop traffic between different bridge networks. Networks are isolation boundaries.', packet: { src: `${IP.legacy}:50112`, dst: `${IP.db}:5432`, proto: 'TCP SYN' }, tone: 'err' },
      ]
    case 'publish': {
      if (!o.published)
        return [
          { at: ['client', 'internet'], title: 'Client connects to 192.168.1.10:8080', text: 'A browser elsewhere tries the host\'s IP on port 8080.', packet: { src: `${IP.client}:51000`, dst: `${IP.host}:8080`, proto: 'TCP SYN' } },
          { at: ['eth0'], title: 'Connection refused', text: 'Without -p there is no DNAT rule and nothing on the host listens on :8080, so the kernel replies RST. The container\'s port 8080 exists only inside its namespace (EXPOSE does not publish).', tone: 'err' },
        ]
      if (o.localhostOnly)
        return [
          { at: ['client', 'internet'], title: 'Client connects to 192.168.1.10:8080', text: 'A browser elsewhere tries the host\'s IP on port 8080.', packet: { src: `${IP.client}:51000`, dst: `${IP.host}:8080`, proto: 'TCP SYN' } },
          { at: ['eth0'], title: 'Refused: published on 127.0.0.1 only', text: '-p 127.0.0.1:8080:8080 only matches connections to the loopback address, so only processes on the host itself (curl localhost:8080) reach the container. A good default for databases.', tone: 'err' },
        ]
      return [
        { at: ['client', 'internet'], title: 'Client connects to 192.168.1.10:8080', text: 'A browser elsewhere connects to the host\'s IP on port 8080.', packet: { src: `${IP.client}:51000`, dst: `${IP.host}:8080`, proto: 'TCP SYN' } },
        { at: ['eth0', 'nat'], title: 'DNAT: destination rewritten', text: 'In the nat table, Docker\'s rule for -p 8080:8080 rewrites the destination to the container\'s IP:port before routing. conntrack remembers the mapping.', packet: { src: `${IP.client}:51000`, dst: `${IP.api}:8080`, proto: 'TCP SYN', changed: 'dst' } },
        { at: ['br', 'veth-a', 'api'], title: 'Routed into the bridge to api', text: 'The host routes 172.18.0.0/16 to br-appnet, which delivers to api via its veth. api sees the client\'s real source IP.', packet: { src: `${IP.client}:51000`, dst: `${IP.api}:8080`, proto: 'TCP SYN' }, tone: 'ok' },
        { at: ['api', 'nat', 'eth0'], title: 'Reply is un-NATed', text: 'api answers 172.18.0.2:8080 → client. conntrack reverses the translation so the client sees the reply coming from 192.168.1.10:8080, matching what it dialed.', packet: { src: `${IP.host}:8080`, dst: `${IP.client}:51000`, proto: 'TCP SYN-ACK', changed: 'src' }, tone: 'ok' },
      ]
    }
    case 'egress':
      return [
        { at: ['api'], title: 'api calls an external API', text: 'api dials 198.51.100.20:443. Its default route points at the bridge (172.18.0.1).', packet: { src: `${IP.api}:38800`, dst: `${IP.remote}:443`, proto: 'TCP SYN' } },
        { at: ['br', 'nat'], title: 'MASQUERADE: source rewritten', text: 'Private 172.18.x addresses are not routable on the outside, so a POSTROUTING MASQUERADE rule rewrites the source to the host\'s address (SNAT).', packet: { src: `${IP.host}:38800`, dst: `${IP.remote}:443`, proto: 'TCP SYN', changed: 'src' } },
        { at: ['eth0', 'internet'], title: 'Out of the host', text: 'The remote server only ever sees 192.168.1.10 (or, further out, your router\'s/cloud NAT\'s public IP).', packet: { src: `${IP.host}:38800`, dst: `${IP.remote}:443`, proto: 'TCP SYN' }, tone: 'ok' },
      ]
  }
}

function N({ at, id, title, sub, kind = 'workload', blocked }: { at: NodeId[]; id: NodeId; title: string; sub?: string; kind?: 'workload' | 'network' | 'control' | 'gate'; blocked?: boolean }) {
  const on = at.includes(id)
  return <NodeBox kind={kind} title={title} sub={sub} active={on} blocked={on && blocked} ariaLabel={`${title}${sub ? `, ${sub}` : ''}${on ? ' (packet here)' : ''}`} />
}

export default function ContainerNetworking() {
  const [flow, setFlow] = useState<Flow>('by-name')
  const [published, setPublished] = useState(true)
  const [localhostOnly, setLocalhostOnly] = useState(false)
  const [connected, setConnected] = useState(false)
  const hs = useMemo(() => hops(flow, { published, localhostOnly, connected }), [flow, published, localhostOnly, connected])
  const s = useStepper(hs.length, 1500)
  const h = hs[Math.min(s.index, hs.length - 1)]
  const change = (fn: () => void) => { fn(); s.reset() }

  const pFlag = published ? (localhostOnly ? ' -p 127.0.0.1:8080:8080' : ' -p 8080:8080') : ''
  const setup = [
    '$ docker network create appnet',
    '$ docker run -d --name db --network appnet -e POSTGRES_PASSWORD=example postgres:18',
    `$ docker run -d --name api --network appnet${pFlag} ghcr.io/example/hello:1.4.2`,
    '$ docker run -d --name legacy ghcr.io/example/legacy:2.0      # default bridge',
    ...(connected ? ['$ docker network connect appnet legacy'] : []),
    '',
    "$ docker network inspect appnet --format '{{range .Containers}}{{.Name}} {{.IPv4Address}} {{end}}'",
    `api ${IP.api}/16 db ${IP.db}/16${connected ? ` legacy ${IP.legacy2}/16` : ''}`,
    '',
    '$ ip -brief link show type veth            # host ends of the veth pairs',
    'veth3c1e2a0@if8  UP  master docker0',
    'veth9a41b7d@if10 UP  master br-1a2b3c4d5e6f',
    'vethd07f5c2@if12 UP  master br-1a2b3c4d5e6f',
    '',
    '$ sudo iptables -t nat -S DOCKER',
    '-N DOCKER',
    ...(published ? [`-A DOCKER ${localhostOnly ? '-d 127.0.0.1/32 ' : ''}! -i br-1a2b3c4d5e6f -p tcp -m tcp --dport 8080 -j DNAT --to-destination ${IP.api}:8080`] : []),
    '$ sudo iptables -t nat -S POSTROUTING | grep 172.18',
    '-A POSTROUTING -s 172.18.0.0/16 ! -o br-1a2b3c4d5e6f -j MASQUERADE',
    '',
    '$ docker exec api cat /etc/resolv.conf     # (needs an image with cat)',
    'nameserver 127.0.0.11',
    'options ndots:0',
  ].join('\n')
  const markFor: Record<Flow, (l: string) => boolean> = {
    'by-name': (l) => l.includes('127.0.0.11') || l.includes('network create') || l.includes('br-1a2b'),
    'default-bridge': (l) => l.includes('legacy') || l.includes('docker0'),
    publish: (l) => l.includes('DNAT') || l.includes('--name api'),
    egress: (l) => l.includes('MASQUERADE'),
  }
  const mark = setup.split('\n').flatMap((l, i) => (markFor[flow](l) ? [i + 1] : []))

  return (
    <Scenario
      packets
      title="Container networking: bridges, veth pairs, NAT and DNS"
      intro={<>Each container has its own network namespace. A <b>veth pair</b> is a virtual cable from the container's <code>eth0</code> into the host, where it plugs into a <b>bridge</b> (a virtual switch). Publishing a port adds a <b>DNAT</b> rule; outbound traffic is <b>masqueraded</b>.</>}
      controls={
        <div className="space-y-2">
          <Seg label="Flow" value={flow} onChange={(f) => change(() => setFlow(f))} options={[
            { value: 'by-name', label: 'api → db by name' },
            { value: 'default-bridge', label: 'legacy → db' },
            { value: 'publish', label: 'client → -p 8080' },
            { value: 'egress', label: 'api → internet' },
          ]} />
          <ControlBar>
            <Toggle label={<>publish <code className="font-mono text-xs">-p 8080:8080</code></>} checked={published} onChange={(v) => change(() => setPublished(v))} />
            <Toggle label={<>bind to <code className="font-mono text-xs">127.0.0.1</code> only</>} checked={localhostOnly} onChange={(v) => change(() => setLocalhostOnly(v))} />
            <Toggle label={<><code className="font-mono text-xs">docker network connect appnet legacy</code></>} checked={connected} onChange={(v) => change(() => setConnected(v))} />
          </ControlBar>
          <StepControls s={s} label="Packet steps" />
        </div>
      }
      main={
        <>
          <Narration title={`${s.index + 1}. ${h.title}`} tone={h.tone}>{h.text}</Narration>
          {h.packet && (
            <div className="overflow-x-auto rounded-lg border border-line" aria-live="polite">
              <table className="w-full font-mono text-[12px]" style={noLig}>
                <caption className="sr-only">Packet headers at this hop</caption>
                <thead><tr className="bg-surface-2/60 text-left text-[11px] text-ink-3"><th className="px-2 py-1 font-medium">✉ packet</th><th className="px-2 py-1 font-medium">source</th><th className="px-2 py-1 font-medium">destination</th></tr></thead>
                <tbody><tr>
                  <td className="px-2 py-1 text-ink-2">{h.packet.proto}</td>
                  <td className={cx('px-2 py-1', h.packet.changed === 'src' ? 'font-bold text-ink' : 'text-ink-2')}>{h.packet.src}{h.packet.changed === 'src' && <Tag tone="warn" icon="✎" className="ml-1">SNAT</Tag>}</td>
                  <td className={cx('px-2 py-1', h.packet.changed === 'dst' ? 'font-bold text-ink' : 'text-ink-2')}>{h.packet.dst}{h.packet.changed === 'dst' && <Tag tone="warn" icon="✎" className="ml-1">DNAT</Tag>}</td>
                </tr></tbody>
              </table>
            </div>
          )}
          <div className="grid gap-2 @lg:grid-cols-[9rem_minmax(0,1fr)]">
            <Region label="Outside" tone="req">
              <div className="grid gap-1.5">
                <N at={h.at} blocked={h.tone === 'err'} id="client" title="client" sub={IP.client} kind="workload" />
                <N at={h.at} blocked={h.tone === 'err'} id="internet" title="network / internet" sub={`remote ${IP.remote}`} kind="network" />
              </div>
            </Region>
            <Region label={`Host ${IP.host}`} tone="control">
              <div className="grid gap-1.5 @md:grid-cols-2">
                <N at={h.at} blocked={h.tone === 'err'} id="eth0" title="eth0 (host NIC)" sub={IP.host} kind="network" />
                <N at={h.at} blocked={h.tone === 'err'} id="nat" title="netfilter nat table" sub="DNAT (-p) · MASQUERADE" kind="gate" />
              </div>
              <div className="mt-2 grid gap-2 @md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                <Region label="default bridge" tone="network" className="bg-surface">
                  <N at={h.at} blocked={h.tone === 'err'} id="docker0" title="docker0" sub="172.17.0.1/16" kind="network" />
                  <div className="ml-3 mt-1.5 border-l border-dashed border-line pl-2">
                    <N at={h.at} blocked={h.tone === 'err'} id="veth-l" title="veth pair" sub="eth0 ↔ host veth" kind="network" />
                    <div className="mt-1.5"><N at={h.at} blocked={h.tone === 'err'} id="legacy" title="legacy" sub={connected ? `${IP.legacy} + eth1 ${IP.legacy2}` : IP.legacy} /></div>
                  </div>
                </Region>
                <Region label="user-defined: appnet" tone="network" className="bg-surface">
                  <N at={h.at} blocked={h.tone === 'err'} id="br" title="br-appnet" sub="172.18.0.1/16" kind="network" />
                  <div className="mt-1.5 grid gap-1.5 @xs:grid-cols-2">
                    <div className="border-l border-dashed border-line pl-2">
                      <N at={h.at} blocked={h.tone === 'err'} id="veth-a" title="veth pair" sub="eth0 ↔ host veth" kind="network" />
                      <div className="mt-1.5"><N at={h.at} blocked={h.tone === 'err'} id="api" title="api" sub={`${IP.api} :8080`} /></div>
                    </div>
                    <div className="border-l border-dashed border-line pl-2">
                      <N at={h.at} blocked={h.tone === 'err'} id="veth-d" title="veth pair" sub="eth0 ↔ host veth" kind="network" />
                      <div className="mt-1.5"><N at={h.at} blocked={h.tone === 'err'} id="db" title="db" sub={`${IP.db} :5432`} /></div>
                    </div>
                  </div>
                  <div className="mt-1.5"><N at={h.at} blocked={h.tone === 'err'} id="dns" title="embedded DNS" sub="127.0.0.11 in each container" kind="control" /></div>
                </Region>
              </div>
            </Region>
          </div>
        </>
      }
      side={<ConfigPanel label="Commands" files={[{ name: 'terminal', lang: 'shell', code: setup, mark, note: 'Interface names, bridge IDs and addresses are illustrative; rules shown for the iptables firewall backend.' }]} />}
      legend={<KindLegend kinds={[{ kind: 'workload', label: 'container / host' }, { kind: 'network', label: 'interface / bridge' }, { kind: 'gate', label: 'NAT rules' }, { kind: 'control', label: 'DNS' }, { kind: 'req', label: 'packet' }]} />}
      guide={[
        { try: 'Step through "api → db by name".', observe: 'A DNS query to 127.0.0.11 comes first; the TCP packet then keeps its real source and destination across the bridge.', why: 'User-defined networks give containers name-based discovery. Inside one network there is no NAT, just switching.' },
        { try: 'Pick "legacy → db", then tick "docker network connect appnet legacy".', observe: 'First: lookup fails and even the IP is blocked. After connecting: legacy gets a second interface and it works.', why: 'Networks are both a DNS scope and an isolation boundary. Put services that talk to each other on the same user-defined network.' },
        { try: 'Pick "client → -p 8080" and watch the destination column; then untick publish, then bind to 127.0.0.1.', observe: 'DNAT rewrites 192.168.1.10:8080 → 172.18.0.2:8080 and the reply is rewritten back. Without -p: refused. Localhost-only: refused from outside.', why: 'EXPOSE is documentation; -p creates the forwarding. Publishing to 0.0.0.0 exposes the port on every host interface, which may bypass a host firewall.' },
        { try: 'Pick "api → internet".', observe: 'The source address changes to the host\'s IP on the way out.', why: 'Container IPs are private to the host; MASQUERADE (SNAT) lets them reach the outside world, and conntrack maps the replies back.' },
      ]}
      assumptions={
        <ul>
          <li>Docker Engine on Linux with the bridge driver and the iptables firewall backend (newer Docker versions also offer nftables; the logic is the same). Rule text is abridged.</li>
          <li>Docker may also start a userland <code>docker-proxy</code> per published port (e.g. for hairpin/localhost traffic); the model shows only the kernel NAT path.</li>
          <li>Inter-network isolation is enforced by Docker's own filter-table chains; their exact names vary between versions.</li>
          <li>IPv4 only; addresses come from the documentation ranges (203.0.113.0/24, 198.51.100.0/24) and Docker's default pools.</li>
          <li>Kubernetes uses the same building blocks (network namespaces, veth pairs) but a CNI plugin decides the wiring, and Pods get routable cluster IPs without per-port NAT.</li>
        </ul>
      }
      docs={[
        { label: 'Docker: networking overview', url: 'https://docs.docker.com/engine/network/' },
        { label: 'Docker: bridge network driver', url: 'https://docs.docker.com/engine/network/drivers/bridge/' },
        { label: 'Docker: port publishing and mapping', url: 'https://docs.docker.com/engine/network/port-publishing/' },
        { label: 'Docker: packet filtering and firewalls', url: 'https://docs.docker.com/engine/network/packet-filtering-firewalls/' },
        { label: 'veth(4)', url: 'https://man7.org/linux/man-pages/man4/veth.4.html' },
        { label: 'network_namespaces(7)', url: 'https://man7.org/linux/man-pages/man7/network_namespaces.7.html' },
      ]}
    />
  )
}
