import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = String.raw`package main

import (
	"fmt"
	"io"
	"net"
)

// serveContainer plays the app inside the container: it tells each
// client which peer address it sees, then closes the connection.
func serveContainer(ln net.Listener) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		fmt.Fprint(c, c.RemoteAddr())
		c.Close()
	}
}

// userlandProxy is what a port-forwarding proxy (like docker-proxy or
// kubectl port-forward) does: accept on the published port and open a NEW
// connection to the container for each client.
func userlandProxy(ln net.Listener, target string) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		go func() {
			defer c.Close()
			up, err := net.Dial("tcp", target)
			if err != nil {
				return
			}
			defer up.Close()
			go io.Copy(up, c)
			io.Copy(c, up)
		}()
	}
}

// call connects to addr and reports whether the container saw our address.
func call(addr string) bool {
	c, err := net.Dial("tcp", addr)
	if err != nil {
		panic(err)
	}
	defer c.Close()
	seen, err := io.ReadAll(c)
	if err != nil {
		panic(err)
	}
	return string(seen) == c.LocalAddr().String()
}

func main() {
	app, err := net.Listen("tcp", "127.0.0.1:0") // "container port 80"
	if err != nil {
		panic(err)
	}
	defer app.Close()
	go serveContainer(app)

	published, err := net.Listen("tcp", "127.0.0.1:0") // "host port 8080"
	if err != nil {
		panic(err)
	}
	defer published.Close()
	go userlandProxy(published, app.Addr().String())

	fmt.Println("direct: container sees the real client:", call(app.Addr().String()))
	fmt.Println("via proxy: container sees the real client:", call(published.Addr().String()))
}`

const pubStarter = String.raw`package main

import (
	"errors"
	"fmt"
	"net/netip"
)

var ErrSpec = errors.New("invalid publish spec")

// Mapping is one published port, as created by docker run -p.
type Mapping struct {
	HostIP        netip.Addr // zero Addr: every host address (0.0.0.0)
	HostPort      uint16
	ContainerPort uint16
	Proto         string // "tcp" or "udp"
}

// ParsePublish parses [hostIP:]hostPort:containerPort[/proto] (IPv4 host
// IPs only). proto defaults to "tcp".
func ParsePublish(spec string) (Mapping, error) {
	// TODO
	return Mapping{}, nil
}

// Match returns the container port a packet for proto/dst is forwarded to:
// the first mapping with the same protocol and host port whose HostIP is
// either unset or equal to dst's address.
func Match(ms []Mapping, proto string, dst netip.AddrPort) (uint16, bool) {
	// TODO
	return 0, false
}

func main() {
	m, err := ParsePublish("127.0.0.1:8080:80")
	fmt.Printf("%+v %v\n", m, err)
	fmt.Println(Match([]Mapping{m}, "tcp", netip.MustParseAddrPort("192.168.1.10:8080")))
}
`

const pubSolution = String.raw`package main

import (
	"errors"
	"fmt"
	"net/netip"
	"strconv"
	"strings"
)

var ErrSpec = errors.New("invalid publish spec")

// Mapping is one published port, as created by docker run -p.
type Mapping struct {
	HostIP        netip.Addr // zero Addr: every host address (0.0.0.0)
	HostPort      uint16
	ContainerPort uint16
	Proto         string // "tcp" or "udp"
}

// ParsePublish parses [hostIP:]hostPort:containerPort[/proto] (IPv4 host
// IPs only). proto defaults to "tcp".
func ParsePublish(spec string) (Mapping, error) {
	m := Mapping{Proto: "tcp"}
	rest, proto, hasProto := strings.Cut(spec, "/")
	if hasProto {
		if proto != "tcp" && proto != "udp" {
			return Mapping{}, fmt.Errorf("%w: protocol %q", ErrSpec, proto)
		}
		m.Proto = proto
	}
	parts := strings.Split(rest, ":")
	switch len(parts) {
	case 2:
	case 3:
		ip, err := netip.ParseAddr(parts[0])
		if err != nil || !ip.Is4() {
			return Mapping{}, fmt.Errorf("%w: host IP %q", ErrSpec, parts[0])
		}
		m.HostIP = ip
		parts = parts[1:]
	default:
		return Mapping{}, fmt.Errorf("%w: %q", ErrSpec, spec)
	}
	var err error
	if m.HostPort, err = port(parts[0]); err != nil {
		return Mapping{}, err
	}
	if m.ContainerPort, err = port(parts[1]); err != nil {
		return Mapping{}, err
	}
	return m, nil
}

func port(s string) (uint16, error) {
	n, err := strconv.ParseUint(s, 10, 16)
	if err != nil || n == 0 {
		return 0, fmt.Errorf("%w: port %q", ErrSpec, s)
	}
	return uint16(n), nil
}

// Match returns the container port a packet for proto/dst is forwarded to:
// the first mapping with the same protocol and host port whose HostIP is
// either unset or equal to dst's address.
func Match(ms []Mapping, proto string, dst netip.AddrPort) (uint16, bool) {
	for _, m := range ms {
		if m.Proto == proto && m.HostPort == dst.Port() && (!m.HostIP.IsValid() || m.HostIP == dst.Addr()) {
			return m.ContainerPort, true
		}
	}
	return 0, false
}

func main() {
	m, err := ParsePublish("127.0.0.1:8080:80")
	fmt.Printf("%+v %v\n", m, err)
	fmt.Println(Match([]Mapping{m}, "tcp", netip.MustParseAddrPort("192.168.1.10:8080")))
}
`

const pubTest = String.raw`package main

import (
	"errors"
	"net/netip"
	"testing"
)

func TestParsePublish(t *testing.T) {
	tests := []struct {
		spec string
		want Mapping
	}{
		{"8080:80", Mapping{HostPort: 8080, ContainerPort: 80, Proto: "tcp"}},
		{"127.0.0.1:8080:80", Mapping{HostIP: netip.MustParseAddr("127.0.0.1"), HostPort: 8080, ContainerPort: 80, Proto: "tcp"}},
		{"5353:53/udp", Mapping{HostPort: 5353, ContainerPort: 53, Proto: "udp"}},
		{"10.0.0.5:443:8443/tcp", Mapping{HostIP: netip.MustParseAddr("10.0.0.5"), HostPort: 443, ContainerPort: 8443, Proto: "tcp"}},
	}
	for _, tt := range tests {
		got, err := ParsePublish(tt.spec)
		if err != nil || got != tt.want {
			t.Errorf("ParsePublish(%q) = %+v, %v; want %+v, nil", tt.spec, got, err, tt.want)
		}
	}
	for _, bad := range []string{"80", "a:80", "8080:0", "8080:70000", "8080:80/sctp", "localhost:8080:80", "1.2.3.4:5:6:7"} {
		if _, err := ParsePublish(bad); !errors.Is(err, ErrSpec) {
			t.Errorf("ParsePublish(%q) error = %v, want ErrSpec", bad, err)
		}
	}
}

func TestMatch(t *testing.T) {
	ms := []Mapping{
		{HostIP: netip.MustParseAddr("127.0.0.1"), HostPort: 9000, ContainerPort: 9000, Proto: "tcp"},
		{HostPort: 8080, ContainerPort: 80, Proto: "tcp"},
		{HostPort: 5353, ContainerPort: 53, Proto: "udp"},
	}
	tests := []struct {
		proto string
		dst   string
		port  uint16
		ok    bool
	}{
		{"tcp", "192.168.1.10:8080", 80, true},
		{"tcp", "127.0.0.1:8080", 80, true},
		{"tcp", "127.0.0.1:9000", 9000, true},
		{"tcp", "192.168.1.10:9000", 0, false}, // published on loopback only
		{"udp", "192.168.1.10:5353", 53, true},
		{"tcp", "192.168.1.10:5353", 0, false}, // wrong protocol
		{"tcp", "192.168.1.10:8081", 0, false},
	}
	for _, tt := range tests {
		p, ok := Match(ms, tt.proto, netip.MustParseAddrPort(tt.dst))
		if p != tt.port || ok != tt.ok {
			t.Errorf("Match(%s %s) = %d, %v; want %d, %v", tt.proto, tt.dst, p, ok, tt.port, tt.ok)
		}
	}
}
`

const natStarter = String.raw`package main

import (
	"fmt"
	"net/netip"
)

// NAT models source NAT (MASQUERADE) with connection tracking, simplified:
// a connection is identified by the container's source address and port.
type NAT struct {
	hostIP netip.Addr
	next   uint16
	out    map[netip.AddrPort]netip.AddrPort // container src -> host src
	back   map[uint16]netip.AddrPort         // host port -> container src
}

// NewNAT returns a NAT that hands out host ports starting at firstPort.
func NewNAT(hostIP netip.Addr, firstPort uint16) *NAT {
	return &NAT{hostIP: hostIP, next: firstPort, out: map[netip.AddrPort]netip.AddrPort{}, back: map[uint16]netip.AddrPort{}}
}

// Out rewrites the source of an outbound packet from a container. Packets of
// a connection already tracked keep the same mapping; a new connection gets
// the next free host port.
func (n *NAT) Out(src netip.AddrPort) netip.AddrPort {
	// TODO
	return src
}

// In maps a reply arriving at the host back to the container address. ok is
// false for packets that do not belong to a tracked connection.
func (n *NAT) In(dst netip.AddrPort) (netip.AddrPort, bool) {
	// TODO
	return dst, true
}

func main() {
	n := NewNAT(netip.MustParseAddr("192.168.1.10"), 40000)
	out := n.Out(netip.MustParseAddrPort("172.18.0.2:51000"))
	fmt.Println(out)
	fmt.Println(n.In(out))
}
`

const natSolution = String.raw`package main

import (
	"fmt"
	"net/netip"
)

// NAT models source NAT (MASQUERADE) with connection tracking, simplified:
// a connection is identified by the container's source address and port.
type NAT struct {
	hostIP netip.Addr
	next   uint16
	out    map[netip.AddrPort]netip.AddrPort // container src -> host src
	back   map[uint16]netip.AddrPort         // host port -> container src
}

// NewNAT returns a NAT that hands out host ports starting at firstPort.
func NewNAT(hostIP netip.Addr, firstPort uint16) *NAT {
	return &NAT{hostIP: hostIP, next: firstPort, out: map[netip.AddrPort]netip.AddrPort{}, back: map[uint16]netip.AddrPort{}}
}

// Out rewrites the source of an outbound packet from a container. Packets of
// a connection already tracked keep the same mapping; a new connection gets
// the next free host port.
func (n *NAT) Out(src netip.AddrPort) netip.AddrPort {
	if m, ok := n.out[src]; ok {
		return m
	}
	m := netip.AddrPortFrom(n.hostIP, n.next)
	n.next++
	n.out[src] = m
	n.back[m.Port()] = src
	return m
}

// In maps a reply arriving at the host back to the container address. ok is
// false for packets that do not belong to a tracked connection.
func (n *NAT) In(dst netip.AddrPort) (netip.AddrPort, bool) {
	if dst.Addr() != n.hostIP {
		return netip.AddrPort{}, false
	}
	src, ok := n.back[dst.Port()]
	return src, ok
}

func main() {
	n := NewNAT(netip.MustParseAddr("192.168.1.10"), 40000)
	out := n.Out(netip.MustParseAddrPort("172.18.0.2:51000"))
	fmt.Println(out)
	fmt.Println(n.In(out))
}
`

const natTest = String.raw`package main

import (
	"net/netip"
	"testing"
)

var host = netip.MustParseAddr("192.168.1.10")

func ap(s string) netip.AddrPort { return netip.MustParseAddrPort(s) }

func TestOutAndIn(t *testing.T) {
	n := NewNAT(host, 40000)
	a := ap("172.18.0.2:51000")
	b := ap("172.18.0.3:51000") // same port, other container
	c := ap("172.18.0.2:51001")

	steps := []struct {
		src  netip.AddrPort
		want string
	}{
		{a, "192.168.1.10:40000"},
		{b, "192.168.1.10:40001"},
		{a, "192.168.1.10:40000"}, // same connection, same mapping
		{c, "192.168.1.10:40002"},
	}
	for i, s := range steps {
		if got := n.Out(s.src); got.String() != s.want {
			t.Fatalf("step %d: Out(%v) = %v, want %s", i, s.src, got, s.want)
		}
	}
	for port, want := range map[string]netip.AddrPort{"192.168.1.10:40000": a, "192.168.1.10:40001": b, "192.168.1.10:40002": c} {
		if got, ok := n.In(ap(port)); !ok || got != want {
			t.Errorf("In(%s) = %v, %v; want %v, true", port, got, ok, want)
		}
	}
}

func TestInUnknown(t *testing.T) {
	n := NewNAT(host, 40000)
	n.Out(ap("172.18.0.2:51000"))
	for _, dst := range []string{"192.168.1.10:40001", "192.168.1.10:8080", "10.0.0.1:40000"} {
		if got, ok := n.In(ap(dst)); ok {
			t.Errorf("In(%s) = %v, true; want an untracked packet to be rejected", dst, got)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cont-networking',
  moduleId: 'b6-m2-containers',
  title: 'Container networking',
  minutes: 16,
  glossary: ['sd-veth-pair', 'sd-linux-bridge', 'sd-cni', 'sd-nat', 'sd-namespace', 'sd-conntrack'],
  objectives: [
    'Explain how a network namespace, a veth pair and a bridge give a container its own IP and connect it to others',
    'Trace a packet through port publishing (DNAT) and outbound masquerading (SNAT) with connection tracking',
    'Explain why containers on a user-defined network resolve each other by name and the default bridge does not',
    'Describe how the Kubernetes network model differs: one IP per pod, no NAT between pods',
    'Diagnose common container networking failures: loopback binds, localhost-only publishing, firewall bypass, lost client IPs',
  ],
  skills: ['cloud', 'networking'],
  intro: md(
    "A container has its own `eth0`, its own IP address, its own routing table and its own `localhost`, yet it shares the host's single kernel and usually a single physical network card. There is no magic: this is the Linux networking from the previous module (`b6-linux-networking`) applied inside a **network namespace**, wired up with virtual cables (**veth pairs**), a virtual switch (a **bridge**) and **NAT rules** in netfilter.",
    "Knowing these four pieces explains every \"works on my machine\" network bug in containers: why `localhost` inside a container is not the host, why a server bound to `127.0.0.1` cannot be reached through a published port, why containers find each other by name on some networks only, and why the application sometimes sees the proxy's address instead of the client's.",
  ),
  analogy: md(
    "Picture an office building (the host) with one street address. Each company inside (a container) has its own internal phone system and extension numbers (its network namespace). A **veth pair** is a phone cable with one plug in the company's office and the other in the building's switchboard room. The **bridge** is the building's internal switchboard: companies can call each other's extensions directly.",
    "Calls from the outside world arrive at the building's main number; the receptionist forwards \"line 8080\" to a specific company's extension (**port publishing, DNAT**). When a company calls out, the caller ID shows the building's number, and the switchboard remembers who placed the call so the reply goes back to the right office (**masquerade, SNAT + connection tracking**).",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'container-networking' } },
    caption: md(
      "Simulation (model). A host with a user-defined bridge network (`appnet`) holding `api` and `db`, the default `docker0` bridge holding `legacy`, and the host's `eth0`. Step a packet through four flows: `api` calls `db` by name (Docker's embedded DNS at `127.0.0.11`, then veth → bridge → veth); `legacy` on the default bridge fails to resolve `db`; an outside client reaches a published port (DNAT rewrites the destination, the reply is un-NATed); and `api` calls the internet (MASQUERADE rewrites the source to the host's address). Toggle publishing, localhost-only publishing and connecting `legacy` to `appnet` to see each failure and fix.",
    ),
  },
  internals: md(
    "### Network namespaces",
    "A network namespace is a complete, separate copy of the network stack: its own interfaces (starting with only a `lo` that is down), addresses, routing table, netfilter rules, sockets and port space (`network_namespaces(7)`). Two containers can both listen on port 80 because they are in different namespaces. `127.0.0.1` inside a container is the **container's** loopback, not the host's.",
    "### veth pairs and bridges",
    "A **veth pair** is two virtual Ethernet interfaces connected back to back: a frame sent into one comes out of the other (`veth(4)`). The runtime creates a pair, moves one end into the container's namespace (renamed `eth0`) and leaves the other end on the host. The host end is attached to a **Linux bridge**, a software Layer 2 switch. Docker's default bridge is `docker0` (172.17.0.0/16 by default, gateway 172.17.0.1); each user-defined network gets its own bridge (`br-<id>`).",
    "Inside the container, the routing table has the bridge subnet as directly connected and a default route via the bridge's IP. Containers on the same bridge talk directly at Layer 2. Containers on different bridges are isolated from each other by netfilter rules the runtime installs.",
    "### Name resolution",
    "On **user-defined** networks, Docker runs an embedded DNS server, reachable inside each container at `127.0.0.11`, that resolves container names and network aliases to their current IPs. The **default** bridge network has no such name resolution (Docker docs: legacy `--link` was the old workaround). Prefer user-defined networks (Compose creates one per project) and refer to services by name: IPs change every time a container is recreated.",
    "### Port publishing: DNAT",
    "`docker run -p 8080:80` publishes container port 80 on host port 8080 on **all host addresses**; `-p 127.0.0.1:8080:80` only on loopback. Publishing installs a **DNAT** rule in the `nat` table (prerouting): a packet to `<host>:8080` has its destination rewritten to `<container IP>:80` and is then routed into the bridge. Connection tracking rewrites the replies back, so the client sees answers from `<host>:8080`. Because only the destination is rewritten, the container sees the **real client IP**. For connections from the host itself to a published port, Docker by default also runs a small user-space proxy (`docker-proxy`, the `userland-proxy` setting), which opens a new connection to the container, so the application sees the proxy's address instead.",
    "### Outbound traffic: SNAT (masquerade)",
    "Container addresses (172.17.x.x) are private and unknown to the rest of the network. When a container connects out, the host forwards the packet (`net.ipv4.ip_forward=1`) and a **MASQUERADE** rule in `nat` postrouting rewrites the source to the host's address and a host port. Docker's rule is the classic `iptables -t nat -A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE`. Conntrack remembers the mapping and reverses it for replies; unsolicited inbound packets match no entry and are not forwarded.",
    "### Kubernetes: a different model",
    "Kubernetes requires (Kubernetes network model) that every **pod** gets its own cluster-wide IP and that pods can reach each other **without NAT**. All containers in a pod share one network namespace (created with the pod's sandbox, often a `pause` container), so they talk over `localhost` and must not use the same port. A **CNI plugin** (Calico, Cilium, Flannel, the cloud provider's) creates the veth pair, assigns the IP from the node's pod CIDR and sets up routes or an overlay to other nodes. Port publishing is rarely used; Services and Ingress (module 4) handle traffic into pods.",
  ),
  deepDive: md(
    "### Build a container network by hand",
    "These commands (as root, on a test machine) build what Docker builds, using `ip` and `nft`:",
    fence(`ip netns add c1                                   # an empty network namespace
ip link add br0 type bridge                       # the virtual switch
ip addr add 172.30.0.1/24 dev br0
ip link set br0 up
ip link add veth-host type veth peer name veth-c1 # the virtual cable
ip link set veth-host master br0 up               # plug one end into the switch
ip link set veth-c1 netns c1                      # move the other end into c1
ip netns exec c1 ip addr add 172.30.0.2/24 dev veth-c1
ip netns exec c1 ip link set veth-c1 up
ip netns exec c1 ip link set lo up
ip netns exec c1 ip route add default via 172.30.0.1
sysctl -w net.ipv4.ip_forward=1                   # let the host route for c1

nft add table ip nat
nft 'add chain ip nat postrouting { type nat hook postrouting priority srcnat; }'
nft add rule ip nat postrouting ip saddr 172.30.0.0/24 oifname != "br0" masquerade
nft 'add chain ip nat prerouting { type nat hook prerouting priority dstnat; }'
nft add rule ip nat prerouting tcp dport 8080 dnat to 172.30.0.2:80`, 'bash'),
    "Now a server listening on port 80 inside `ip netns exec c1 ...` is reachable on the host's port 8080 from other machines, and `c1` can reach the internet. Everything a container runtime adds on top (IP allocation, DNS, isolation rules between networks, cleanup) is bookkeeping around these primitives.",
  ),
  tradeoffs: md(
    "### Bridge networking vs host networking",
    "- **Bridge (default)**: isolation, per-container IPs, any number of containers on the same port. Cost: NAT and an extra hop (small but measurable at very high packet rates), and port mappings to manage.\n- **Host (`--network host`)**: the container uses the host's namespace directly. No NAT, best performance, the app sees real addresses. Cost: no network isolation, port conflicts between containers, and the app's ports are exposed on every host interface. Fit: network-heavy infrastructure (proxies, monitoring agents), not ordinary services.\n- **None**: only loopback, for batch jobs that should not talk to anything.",
    "### Publishing on all addresses vs loopback",
    "`-p 8080:80` is convenient and exposes the port to the whole network, and on Docker hosts published ports are reachable **even if a host firewall such as ufw appears to block them**, because Docker's NAT rules divert the traffic before ufw's rules see it (Docker docs, \"Docker and ufw\"). For development databases and admin UIs, publish on `127.0.0.1` only.",
    "### NAT vs flat routable networks",
    "NAT conserves addresses and hides internal topology, but loses client IPs at user-space proxies and complicates protocols that embed addresses. The Kubernetes model of flat, routable pod IPs makes service-to-service traffic simpler and observable, at the cost of needing a CNI plugin and enough address space for every pod.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `direct: container sees the real client: true
via proxy: container sees the real client: false`,
  },
  walkthrough: [
    { lines: [9, 20], text: "The \"container\" app answers every connection with the peer address it sees (`RemoteAddr`), the address it would log or rate-limit by." },
    { lines: [22, 42], text: "A user-space port forwarder, the same idea as `docker-proxy` or `kubectl port-forward`: for each client it accepts on the published port, it dials a **new** connection to the container and copies bytes both ways." },
    { lines: [44, 56], text: "The client connects, reads the address the app saw, and compares it with its own local address." },
    { lines: [58, 71], text: "Two loopback listeners stand in for container port 80 and host port 8080." },
    { lines: [73, 74], text: "Directly, the app sees the real client. Through the proxy, it sees the proxy's own outbound connection: the client's address is gone. Kernel DNAT (the normal path for external traffic to a published port) does **not** have this problem, because it only rewrites the destination. Proxies that must preserve it pass it in a header (`X-Forwarded-For`, module 4) or the PROXY protocol." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'container-networking' } },
    instructions: md(
      "**In the simulation:**",
      "1. Pick the published-port flow and turn publishing off: the client's connection to `192.168.1.10:8080` is refused, because no rule or socket handles that port on the host.\n2. Turn publishing on but restrict it to localhost (`-p 127.0.0.1:8080:8080`): the external client is still refused. Only processes on the host itself can use it.\n3. Pick the default-bridge flow: `legacy` cannot resolve `db`, and even by IP it is blocked, because the two bridges are isolated. Connect `legacy` to `appnet` and both problems disappear.\n4. Pick the egress flow and watch the source address change from `172.18.0.2` to the host's address at the masquerade step, and change back for the reply.",
      "**In the Go example (real execution):** change line 71 so the proxy forwards to a port where nothing listens, for example `go userlandProxy(published, \"127.0.0.1:1\")`, and run. The client still connects (the published port accepts), but the proxy's dial to the \"container\" is refused and it closes the connection: `call` gets an empty answer and the second line prints `false` for a new reason. That is what a published port looks like when the app inside crashed or binds the wrong address: connect succeeds, then an immediate empty reply or reset. (An HTTP reverse proxy turns the same failure into `502 Bad Gateway`.)",
      "Why: every container network failure is one of the primitives: a socket bound to the wrong address, a missing or restricted NAT rule, isolation between bridges, or a proxy hop that replaces the client address.",
    ),
  },
  production: md(
    "- **Bind `0.0.0.0` / `:PORT` inside containers**; decide exposure with `-p` (or Services in Kubernetes), not with the bind address.\n- **Use user-defined networks** (or Compose's default network) and service names, never container IPs.\n- **Publish sensitive ports on 127.0.0.1**, and remember that Docker's NAT rules bypass ufw-style host firewalls for published ports; use the `DOCKER-USER` chain or the cloud firewall to restrict them.\n- **Know where the client IP is lost**: kernel DNAT keeps it, user-space proxies and load balancers in proxy mode replace it. Read the real client from `X-Forwarded-For` only when it is set by a proxy you trust.\n- **Watch conntrack** on busy hosts: every NATed connection uses a conntrack entry; a full table drops new connections (`nf_conntrack: table full, dropping packet` in the kernel log).\n- **MTU**: overlay networks (VXLAN) add headers; if the pod MTU is not lowered to match, large packets are dropped while small requests work, the classic \"health checks pass but uploads hang\" symptom.\n- **Debug from inside the namespace**: `docker exec`, `nsenter -t <pid> -n`, or `kubectl debug` with a tools image, then `ip addr`, `ip route`, `ss -ltn`.",
  ),
  mistakes: [
    {
      title: 'Using localhost to reach another container',
      wrong: `# in the api container
DATABASE_URL=postgres://app@localhost:5432/app`,
      right: `# api and db on the same user-defined network (e.g. Compose)
DATABASE_URL=postgres://app@db:5432/app`,
      explanation: "`localhost` inside a container is that container's own loopback; there is no database there. On a user-defined network, use the other container's name, which the embedded DNS resolves. (In a Kubernetes pod, `localhost` **does** reach sidecars in the same pod, because they share a network namespace; other pods are reached through Services.)",
    },
    {
      title: 'Exposing a database to the network by publishing on all addresses',
      wrong: `docker run -d -p 5432:5432 postgres:17`,
      right: `docker run -d -p 127.0.0.1:5432:5432 postgres:17`,
      explanation: "The first form listens on every host address, and the NAT rule takes effect before ufw-style host firewall rules, so the database can be reachable from the whole network even when the firewall \"denies\" 5432. Publish development services on loopback, and do not publish at all for container-to-container traffic.",
    },
    {
      title: 'Trusting RemoteAddr behind a proxy',
      wrong: `ip := r.RemoteAddr // used for rate limiting`,
      right: `ip := clientIP(r, trustedProxies) // X-Forwarded-For, only from known proxies`,
      explanation: "Behind a user-space proxy or a load balancer, `RemoteAddr` is the proxy's address: every client looks the same and one rate-limit bucket throttles everyone. Take the client address from `X-Forwarded-For` (or the PROXY protocol) only when the immediate peer is a trusted proxy; otherwise clients can forge it.",
    },
  ],
  bestPractices: [
    "Treat each container as its own host: its own localhost, IP and port space.",
    "Put cooperating containers on a user-defined network and address them by name.",
    "Bind servers to all interfaces inside the container and control exposure with publishing or Services.",
    "Publish only what must be reachable from outside, and on 127.0.0.1 when only the host needs it.",
    "Know which hops are NAT (client IP kept) and which are proxies (client IP replaced), and propagate the client address explicitly.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "`docker run -p 8080:80 web` and the server inside listens on `127.0.0.1:80`. `curl localhost:80` inside the container works, but `curl http://<host>:8080` from another machine fails. Why?",
      options: [
        'Port 8080 is blocked by the host firewall',
        'DNAT sends the packet to the container eth0 address, but the server only accepts connections on the container loopback',
        'Containers cannot receive traffic from other machines without host networking',
        'The bridge does not forward TCP',
      ],
      answer: 1,
      explanation: "DNAT rewrites the destination to `<container IP>:80`, which arrives on the container's `eth0`. A socket bound to `127.0.0.1` inside the container's namespace does not accept it. Bind `0.0.0.0:80` (or `:80` in Go).",
    },
    {
      kind: 'mcq',
      prompt: "Two containers on Docker's **default** bridge network try to reach each other by name (the app connects to `db:5432`). What happens?",
      options: [
        'It works: Docker DNS resolves container names on every network',
        'Name resolution fails: the default bridge has no embedded DNS for container names; use a user-defined network',
        'It works only if both containers publish port 5432',
        'It fails because containers on one bridge cannot communicate at all',
      ],
      answer: 1,
      explanation: "Docker's embedded DNS (127.0.0.11) resolves names on user-defined networks only. On the default bridge the containers can reach each other by IP, but not by name.",
    },
    {
      kind: 'mcq',
      prompt: "In a Kubernetes pod, the app container listens on `:8080` and a sidecar container sends it requests. What address should the sidecar use?",
      options: [
        'The node IP and a NodePort',
        'localhost:8080, because all containers in a pod share one network namespace',
        'The app container\'s own container IP, different from the pod IP',
        'The Service name, because containers in a pod cannot talk directly',
      ],
      answer: 1,
      explanation: "A pod has one network namespace and one IP for all its containers, so they communicate over `localhost` (and cannot both bind the same port). There are no per-container IPs inside a pod.",
    },
    {
      kind: 'findbug',
      prompt: "This Compose file should let `api` reach `db` and keep the database private to the host. Which line is the problem?",
      code: `services:
  api:
    image: registry.example.com/team/api:1.4.2
    ports:
      - "8080:8080"
    environment:
      DATABASE_URL: postgres://app@db:5432/app
  db:
    image: postgres:17
    ports:
      - "5432:5432"`,
      bugLines: [11],
      explanation: "`api` reaches `db` over the project's network by name; no publishing is needed for that. Line 11 publishes PostgreSQL on every host address (and past ufw-style firewalls). Remove the `ports` entry for `db`, or use `\"127.0.0.1:5432:5432\"` if you need local access.",
    },
  ],
  exercises: [
    {
      id: 'b6-cont-networking-ex1',
      title: 'Parse and match published ports',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two halves of port publishing.",
        "- `ParsePublish(spec)` parses a `docker run -p` value `[hostIP:]hostPort:containerPort[/proto]` (IPv4 host IPs only; `proto` is `tcp` or `udp`, default `tcp`). Ports are 1–65535. Anything else returns an error wrapping `ErrSpec` (including `localhost:8080:80`: the host part must be an IP).\n- `Match(ms, proto, dst)` returns the container port that a packet to `dst` would be DNATed to: the first mapping with the same protocol and host port whose `HostIP` is unset (all addresses) or equal to `dst`'s address.",
        "The tests include the classic case: a port published on `127.0.0.1` is not reachable on the host's LAN address.",
      ),
      starter: pubStarter,
      solution: pubSolution,
      hints: [
        "Cut off `/proto` first with `strings.Cut`, then `strings.Split` the rest on `:` and switch on the number of parts.",
        "`strconv.ParseUint(s, 10, 16)` rejects values above 65535; reject 0 yourself.",
        "`netip.ParseAddr` plus `Is4()` validates the host IP; the zero `netip.Addr` has `IsValid() == false`.",
      ],
      check: { type: 'test', testCode: pubTest },
      expectedOutputDescription: "`go test` passes `TestParsePublish` and `TestMatch`.",
    },
    {
      id: 'b6-cont-networking-ex2',
      title: 'Masquerade with connection tracking',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Model outbound NAT. `Out(src)` rewrites a container's source address to the host IP and a host port: a connection already tracked keeps its mapping, a new one gets the next port (starting at `firstPort`). `In(dst)` maps a reply arriving at the host back to the container address, and rejects (`ok == false`) anything that does not belong to a tracked connection or is not addressed to the host IP.",
        "Two containers may use the same source port; they must still get different host ports. (Real conntrack keys on the full 5-tuple including the remote address; this model keys on the container source only.)",
      ),
      starter: natStarter,
      solution: natSolution,
      hints: [
        "Keep two maps: container source → host address, and host port → container source.",
        "`netip.AddrPortFrom(n.hostIP, n.next)` builds the mapped address; increment `n.next` only for new connections.",
        "`In` must check `dst.Addr() == n.hostIP` before looking up the port.",
      ],
      check: { type: 'test', testCode: natTest },
      expectedOutputDescription: "`go test` passes `TestOutAndIn` and `TestInUnknown`.",
    },
  ],
  realWorld: md(
    "- **Docker networking**: Docker's documentation describes bridge networks, the embedded DNS server on user-defined networks, port publishing with NAT rules and the `userland-proxy`, and warns that published ports bypass ufw (\"Docker and ufw\" in the packet filtering and firewalls page).\n- **Kubernetes**: the Kubernetes networking concepts page states the model: every pod has its own cluster-wide IP, containers in a pod share a network namespace and reach each other on localhost, and pods communicate without NAT. CNI plugins implement it.\n- **Kernel primitives**: `network_namespaces(7)` and `veth(4)` describe the building blocks; the same primitives are used by Podman, containerd, LXC and systemd-nspawn.",
  ),
  goConnection: {
    lessons: ['l5-net-http-server-config', 'l5-middleware-essentials', 'l5-rate-limiting', 'l7-docker-basics', 'l7-k8s-deploying'],
    note: md(
      "The example is a working user-space port forwarder in a dozen lines of Go (`net.Listen`, `net.Dial`, two `io.Copy`s), which is essentially what `docker-proxy` is. Middleware that reads the client IP (logging, rate limiting from Level 5) must account for these hops; `net/netip` types make NAT and routing logic allocation-free and comparable with `==`.",
    ),
  },
  summary: [
    'A network namespace gives a container its own interfaces, routes, sockets and localhost.',
    'veth pairs connect the namespace to a host bridge, a software switch; containers on one bridge talk directly.',
    'User-defined Docker networks resolve container names via embedded DNS at 127.0.0.11; the default bridge does not.',
    'Publishing a port installs DNAT (client IP kept); outbound traffic is masqueraded (SNAT) with conntrack reversing replies.',
    'User-space proxies (docker-proxy, port-forward) replace the client address; pass it on in headers when it matters.',
    'Kubernetes gives each pod one routable IP shared by its containers, with no NAT between pods, implemented by a CNI plugin.',
  ],
  furtherReading: [
    { title: 'network_namespaces(7) — Linux manual page', url: 'https://man7.org/linux/man-pages/man7/network_namespaces.7.html', kind: 'official' },
    { title: 'veth(4) — Linux manual page', url: 'https://man7.org/linux/man-pages/man4/veth.4.html', kind: 'official' },
    { title: 'Docker docs: Bridge network driver', url: 'https://docs.docker.com/engine/network/drivers/bridge/', kind: 'official' },
    { title: 'Docker docs: Port publishing and mapping', url: 'https://docs.docker.com/engine/network/port-publishing/', kind: 'official' },
    { title: 'Docker docs: Packet filtering and firewalls (Docker and ufw)', url: 'https://docs.docker.com/engine/network/packet-filtering-firewalls/', kind: 'official' },
    { title: 'Kubernetes docs: Services, Load Balancing, and Networking (the network model)', url: 'https://kubernetes.io/docs/concepts/services-networking/', kind: 'official' },
    { title: 'CNI: the Container Network Interface', url: 'https://www.cni.dev/', kind: 'official' },
  ],
  thinking: {
    model:
      "Each container lives in its own small network world with its own localhost, wired to the host by a virtual cable into a software switch. Every 'why can't A reach B' is a question about which world each side lives in and what NAT rewrote on the way.",
    questions: [
      'Are the two containers in the same network namespace, the same bridge network, or neither?',
      "Which name or IP is the client using, and does that network's DNS resolve it?",
      'Is the port published, and on which host address?',
      'Does any hop rewrite the source address (SNAT, a user-space proxy), hiding the real client?',
      'In Kubernetes, which CNI plugin provides pod networking, and do network policies restrict it?',
    ],
    approach: [
      'Draw the namespaces and bridges involved, and mark where each process listens.',
      'Use service or container names on a user-defined network, never localhost, to reach another container.',
      'Publish only what the outside needs, bound to 127.0.0.1 when only the host should reach it.',
      'Trace NAT: DNAT on the way in, masquerade on the way out, and note where the client IP is lost.',
      'If the client IP matters, carry it in a trusted header from the proxy and only trust that header from known proxies.',
    ],
    rulesOfThumb: [
      "localhost means 'this container', not 'this machine'.",
      'Databases should not be published on 0.0.0.0; keep them on an internal network.',
      'Trust X-Forwarded-For only when the immediate peer is your own proxy.',
      'In Kubernetes, containers in one pod share localhost; pods talk by IP or Service name.',
    ],
    misconceptions: [
      {
        myth: 'Containers on the same host can reach each other on localhost.',
        reality: 'Each has its own network namespace; only containers in the same pod or namespace share localhost.',
      },
      {
        myth: "RemoteAddr is always the client's IP.",
        reality: "Behind a proxy or port-forwarder, it is the proxy's address.",
      },
    ],
    models: ['boundaries-and-contracts', 'follow-one-request', 'think-like-an-attacker'],
  },
}
