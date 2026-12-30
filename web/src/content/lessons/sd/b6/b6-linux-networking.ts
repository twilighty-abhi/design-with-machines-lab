import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = String.raw`package main

import (
	"errors"
	"fmt"
	"net"
	"syscall"
)

func port(a net.Addr) int { return a.(*net.TCPAddr).Port }

func main() {
	// 1. Port 0: the kernel picks a free ephemeral port for us.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	defer ln.Close()
	addr := ln.Addr().String()
	fmt.Println("listening, kernel chose a port:", port(ln.Addr()) > 0)

	// 2. Only one listener per address:port.
	_, err = net.Listen("tcp", addr)
	fmt.Println("second listen:", errors.Is(err, syscall.EADDRINUSE))

	// 3. Nobody listening: the kernel answers SYN with RST.
	tmp, _ := net.Listen("tcp", "127.0.0.1:0")
	closed := tmp.Addr().String()
	tmp.Close()
	_, err = net.Dial("tcp", closed)
	fmt.Println("dial closed port refused:", errors.Is(err, syscall.ECONNREFUSED))

	// 4. Handshakes complete before Accept: the kernel queues them.
	var clients []net.Conn
	for range 3 {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			panic(err)
		}
		defer c.Close()
		clients = append(clients, c)
	}
	fmt.Println("dials completed before any Accept:", len(clients))

	// 5. Each accepted connection is its own socket (and file descriptor),
	// identified by the 4-tuple (src IP, src port, dst IP, dst port).
	for i, c := range clients {
		s, err := ln.Accept()
		if err != nil {
			panic(err)
		}
		defer s.Close()
		fmt.Printf("conn %d: server local port = listen port: %v, peer port = client's port: %v\n",
			i+1, port(s.LocalAddr()) == port(ln.Addr()),
			port(s.RemoteAddr()) == port(c.LocalAddr()))
	}
}`

const routeStarter = String.raw`package main

import (
	"fmt"
	"net/netip"
)

// Route is one row of a routing table, like a line of "ip route".
// Via is the next-hop gateway; the zero Addr means "directly connected".
type Route struct {
	Prefix netip.Prefix
	Via    netip.Addr
	Dev    string
}

// Lookup returns the route the kernel would use for dst: among the routes
// whose prefix contains dst, the one with the longest prefix. On a tie the
// earlier route wins. ok is false if no route matches.
func Lookup(table []Route, dst netip.Addr) (r Route, ok bool) {
	// TODO: longest-prefix match
	return Route{}, false
}

func main() {
	table := []Route{
		{Prefix: netip.MustParsePrefix("0.0.0.0/0"), Via: netip.MustParseAddr("10.0.0.1"), Dev: "eth0"},
		{Prefix: netip.MustParsePrefix("10.0.0.0/24"), Dev: "eth0"},
	}
	fmt.Println(Lookup(table, netip.MustParseAddr("10.0.0.7")))
}
`

const routeSolution = String.raw`package main

import (
	"fmt"
	"net/netip"
)

// Route is one row of a routing table, like a line of "ip route".
// Via is the next-hop gateway; the zero Addr means "directly connected".
type Route struct {
	Prefix netip.Prefix
	Via    netip.Addr
	Dev    string
}

// Lookup returns the route the kernel would use for dst: among the routes
// whose prefix contains dst, the one with the longest prefix. On a tie the
// earlier route wins. ok is false if no route matches.
func Lookup(table []Route, dst netip.Addr) (r Route, ok bool) {
	best := -1
	for _, rt := range table {
		if rt.Prefix.Contains(dst) && rt.Prefix.Bits() > best {
			r, best = rt, rt.Prefix.Bits()
		}
	}
	return r, best >= 0
}

func main() {
	table := []Route{
		{Prefix: netip.MustParsePrefix("0.0.0.0/0"), Via: netip.MustParseAddr("10.0.0.1"), Dev: "eth0"},
		{Prefix: netip.MustParsePrefix("10.0.0.0/24"), Dev: "eth0"},
	}
	fmt.Println(Lookup(table, netip.MustParseAddr("10.0.0.7")))
}
`

const routeTest = String.raw`package main

import (
	"net/netip"
	"testing"
)

func p(s string) netip.Prefix { return netip.MustParsePrefix(s) }
func a(s string) netip.Addr   { return netip.MustParseAddr(s) }

var node = []Route{
	{Prefix: p("0.0.0.0/0"), Via: a("10.0.0.1"), Dev: "eth0"},
	{Prefix: p("10.0.0.0/24"), Dev: "eth0"},
	{Prefix: p("10.244.0.0/16"), Via: a("10.0.0.12"), Dev: "eth0"},
	{Prefix: p("10.244.1.0/24"), Dev: "cni0"},
	{Prefix: p("172.17.0.0/16"), Dev: "docker0"},
	{Prefix: p("172.17.0.0/16"), Dev: "br-shadowed"},
}

func TestLookup(t *testing.T) {
	tests := []struct {
		dst, dev, via string
	}{
		{"10.244.1.7", "cni0", ""},
		{"10.244.3.4", "eth0", "10.0.0.12"},
		{"10.0.0.9", "eth0", ""},
		{"8.8.8.8", "eth0", "10.0.0.1"},
		{"172.17.0.2", "docker0", ""},
	}
	for _, tt := range tests {
		r, ok := Lookup(node, a(tt.dst))
		via := ""
		if r.Via.IsValid() {
			via = r.Via.String()
		}
		if !ok || r.Dev != tt.dev || via != tt.via {
			t.Errorf("Lookup(%s) = {dev %q via %q}, %v; want {dev %q via %q}, true", tt.dst, r.Dev, via, ok, tt.dev, tt.via)
		}
	}
}

func TestNoRoute(t *testing.T) {
	noDefault := node[1:]
	if r, ok := Lookup(noDefault, a("8.8.8.8")); ok {
		t.Errorf("Lookup without a default route = %+v, true; want no route", r)
	}
	if r, ok := Lookup(node, a("2001:db8::1")); ok {
		t.Errorf("IPv6 destination matched IPv4 route %+v", r)
	}
}
`

const fwStarter = String.raw`package main

import (
	"fmt"
	"net/netip"
)

type Packet struct {
	Src   netip.Addr
	Proto string // "tcp" or "udp"
	DPort uint16
}

// Rule matches a packet when every non-zero field matches:
// Src (the zero Prefix matches any source), Proto ("" matches any) and
// DPort (0 matches any).
type Rule struct {
	Src     netip.Prefix
	Proto   string
	DPort   uint16
	Verdict string // "accept" or "drop"
}

// Evaluate walks the chain like netfilter: the first matching rule decides.
// If none matches, the chain's policy decides and rule is -1.
func Evaluate(chain []Rule, policy string, p Packet) (verdict string, rule int) {
	// TODO
	return "accept", 0
}

func main() {
	chain := []Rule{{Proto: "tcp", DPort: 8080, Verdict: "accept"}}
	fmt.Println(Evaluate(chain, "drop", Packet{Src: netip.MustParseAddr("203.0.113.7"), Proto: "tcp", DPort: 22}))
}
`

const fwSolution = String.raw`package main

import (
	"fmt"
	"net/netip"
)

type Packet struct {
	Src   netip.Addr
	Proto string // "tcp" or "udp"
	DPort uint16
}

// Rule matches a packet when every non-zero field matches:
// Src (the zero Prefix matches any source), Proto ("" matches any) and
// DPort (0 matches any).
type Rule struct {
	Src     netip.Prefix
	Proto   string
	DPort   uint16
	Verdict string // "accept" or "drop"
}

func (r Rule) matches(p Packet) bool {
	return (!r.Src.IsValid() || r.Src.Contains(p.Src)) &&
		(r.Proto == "" || r.Proto == p.Proto) &&
		(r.DPort == 0 || r.DPort == p.DPort)
}

// Evaluate walks the chain like netfilter: the first matching rule decides.
// If none matches, the chain's policy decides and rule is -1.
func Evaluate(chain []Rule, policy string, p Packet) (verdict string, rule int) {
	for i, r := range chain {
		if r.matches(p) {
			return r.Verdict, i
		}
	}
	return policy, -1
}

func main() {
	chain := []Rule{{Proto: "tcp", DPort: 8080, Verdict: "accept"}}
	fmt.Println(Evaluate(chain, "drop", Packet{Src: netip.MustParseAddr("203.0.113.7"), Proto: "tcp", DPort: 22}))
}
`

const fwTest = String.raw`package main

import (
	"net/netip"
	"testing"
)

var input = []Rule{
	{Src: netip.MustParsePrefix("10.0.0.0/8"), Proto: "tcp", DPort: 22, Verdict: "accept"},
	{Proto: "tcp", DPort: 22, Verdict: "drop"},
	{Proto: "tcp", DPort: 443, Verdict: "accept"},
	{Src: netip.MustParsePrefix("192.0.2.0/24"), Verdict: "drop"},
	{Proto: "udp", DPort: 53, Verdict: "accept"},
}

func TestEvaluate(t *testing.T) {
	tests := []struct {
		src     string
		proto   string
		port    uint16
		verdict string
		rule    int
	}{
		{"10.1.2.3", "tcp", 22, "accept", 0},
		{"203.0.113.7", "tcp", 22, "drop", 1},
		{"192.0.2.9", "tcp", 443, "accept", 2}, // earlier accept wins over the later drop
		{"192.0.2.9", "udp", 53, "drop", 3},
		{"203.0.113.7", "udp", 53, "accept", 4},
		{"203.0.113.7", "tcp", 8080, "drop", -1},
	}
	for _, tt := range tests {
		v, r := Evaluate(input, "drop", Packet{Src: netip.MustParseAddr(tt.src), Proto: tt.proto, DPort: tt.port})
		if v != tt.verdict || r != tt.rule {
			t.Errorf("%s %s/%d: got %s (rule %d), want %s (rule %d)", tt.src, tt.proto, tt.port, v, r, tt.verdict, tt.rule)
		}
	}
}

func TestPolicy(t *testing.T) {
	if v, r := Evaluate(nil, "accept", Packet{Src: netip.MustParseAddr("198.51.100.1"), Proto: "tcp", DPort: 1}); v != "accept" || r != -1 {
		t.Errorf("empty chain: got %s (rule %d), want the policy accept (rule -1)", v, r)
	}
}
`

export const lesson: Lesson = {
  id: 'b6-linux-networking',
  moduleId: 'b6-m1-linux',
  title: 'Linux networking for services',
  minutes: 14,
  glossary: ['sd-listen-backlog', 'sd-netfilter', 'sd-conntrack', 'sd-nat', 'sd-tcp', 'sd-namespace'],
  objectives: [
    'Read interfaces, addresses and the routing table, and predict which route a packet takes (longest-prefix match)',
    'Explain bind addresses (0.0.0.0 vs 127.0.0.1), ports, ephemeral ports and the 4-tuple that identifies a connection',
    'Describe the SYN and accept queues behind the listen backlog and what happens when they overflow',
    'Explain netfilter hooks, tables and chains, and how iptables/nftables rules filter and NAT packets',
    'Diagnose "connection refused", "connection timed out" and "address already in use"',
  ],
  skills: ['cloud', 'networking'],
  intro: md(
    "When a Go service \"can't be reached\", the cause is almost never in the handler. It is that the process listens on the wrong address, a route sends the packet out of the wrong interface, a firewall rule drops it, or the kernel's accept queue is full. Containers and Kubernetes are built from the same pieces: virtual interfaces, routes and netfilter rules.",
    "This lesson covers the Linux networking a service engineer needs to read and debug: interfaces and routes (`ip addr`, `ip route`), sockets and the listen backlog (`ss`), and packet filtering and NAT with netfilter (`iptables`, `nftables`). B1's networking lessons cover the protocols; here we look at what one Linux host does with them.",
  ),
  analogy: md(
    "Think of a large office building's mailroom. **Interfaces** are the building's doors (the loading dock `eth0`, the internal mail chute `lo`). The **routing table** is the sorting chart on the wall: \"anything for floor 10.244.1.x goes down chute cni0, anything else goes out the loading dock to the courier at 10.0.0.1\"; the most specific line on the chart wins. **Ports** are the room numbers, and a **listening socket** is a receptionist who answers knocks at one room. Visitors who arrive while the receptionist is busy wait in a lobby of fixed size (the **accept queue**); when it is full, new visitors are turned away.",
    "**Netfilter** is building security with checkpoints at fixed places (on entry, before sorting, on exit). Each checkpoint has an ordered list of rules (\"badge from 10.x? let in\"); the first rule that matches decides, and the checkpoint has a default answer if none does. Security can also relabel envelopes (NAT), which is how a published container port works.",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'osi-layers' } },
    caption: md(
      "Simulation (model). An HTTP request is wrapped in a TCP segment (ports), an IP packet (addresses) and an Ethernet frame (MAC addresses of the next hop). At the router the frame is stripped and rebuilt, and NAT rewrites the source address. The kernel's routing table decides the next hop and interface for the IP packet; netfilter hooks see the packet at the IP layer.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'tcp-handshake' } },
      caption: md(
        "Simulation (model). The three-way handshake is completed by the **kernel**, before your program calls `Accept`. Fully established connections wait in the listener's accept queue; the FIN exchange at the end leaves the side that closed first in `TIME_WAIT`.",
      ),
    },
  ],
  internals: md(
    "### Interfaces, addresses and routes",
    "A network interface is a device the kernel can send packets through: physical (`eth0`, `ens5`), loopback (`lo`, 127.0.0.1) or virtual (`veth` pairs, bridges like `docker0`/`cni0`, tunnels, VLANs). Each has one or more addresses with a prefix length (`10.0.0.5/24` means the host is on the 10.0.0.0/24 subnet and can reach those addresses directly).",
    "For every outgoing packet the kernel looks up the destination in the **routing table** and uses the **longest matching prefix**. A directly connected route sends the packet out the interface to the destination itself; a route with `via` sends it to a gateway (the next hop), whose MAC address the kernel finds with ARP (IPv4) or neighbour discovery (IPv6). `0.0.0.0/0` (the default route) matches everything and so loses to any more specific route.",
    fence(`$ ip -br addr
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             10.0.0.5/24
cni0             UP             10.244.1.1/24
$ ip route
default via 10.0.0.1 dev eth0
10.0.0.0/24 dev eth0 proto kernel scope link src 10.0.0.5
10.244.0.0/16 via 10.0.0.12 dev eth0
10.244.1.0/24 dev cni0 proto kernel scope link src 10.244.1.1
$ ip route get 10.244.3.4
10.244.3.4 via 10.0.0.12 dev eth0 src 10.0.0.5 uid 1000`, 'bash'),
    "This is the shape of a Kubernetes node: pods on this node (10.244.1.0/24) are reached through the local bridge, pods on other nodes (rest of 10.244.0.0/16) through another node, everything else through the default gateway. `ip route get` asks the kernel the question directly.",
    "### Sockets, bind addresses and ports",
    "A socket is a kernel object your program reaches through a file descriptor. A server `bind`s a socket to an address and port, then `listen`s. The address matters:",
    "- `127.0.0.1:8080`: only connections arriving on the loopback interface, so only from the same network namespace (the same host, or the same container or pod).\n- `0.0.0.0:8080` (or `:8080` in Go, which also covers IPv6 `[::]`): every interface.\n- `10.0.0.5:8080`: only that address.",
    "A TCP connection is identified by its **4-tuple**: source IP, source port, destination IP, destination port. Every accepted connection is a new socket (a new descriptor) sharing the listener's local port; the client side gets an **ephemeral port** from `net.ipv4.ip_local_port_range` (32768–60999 by default on Linux). A client that opens many short connections to one destination can exhaust those ports, especially with connections parked in `TIME_WAIT`: reuse connections (Go's `http.Transport` pools them) instead.",
    "### The listen backlog",
    "The kernel, not your program, completes the TCP handshake. A listener has two queues: the **SYN queue** for half-open connections (SYN received, SYN-ACK sent) and the **accept queue** for completed connections waiting for `accept()`. The accept queue's size is the `backlog` argument to `listen(2)`, capped by `net.core.somaxconn` (4096 by default since Linux 5.4). Go passes the value of `somaxconn` as the backlog (it reads `/proc/sys/net/core/somaxconn`, see `net/sock_linux.go`).",
    "If the process accepts too slowly, the accept queue fills and the kernel starts dropping new SYNs and handshake-completing ACKs (counted as `ListenOverflows` in `nstat`): clients see slow connects and retransmissions, not a clean error. In Go, `http.Server` accepts in a loop and hands each connection to a goroutine, so busy handlers rarely cause this; a stalled or CPU-throttled process does. `ss -ltn` shows each listener's current queue (`Recv-Q`) and maximum (`Send-Q`).",
    "### Errors you will see, and what they mean",
    "- **connection refused** (`ECONNREFUSED`): the packet reached a host, but nothing listens on that address and port, so the kernel answered with a TCP RST (or a firewall `reject` rule did). Usually a wrong port, a wrong bind address or a process that is not running.\n- **connection timed out**: nothing answered at all. A firewall `drop` rule, a missing route, a security group, or the host is down.\n- **address already in use** (`EADDRINUSE`): another socket already listens on that address and port (often an old instance of the same program).\n- **no route to host** (`EHOSTUNREACH`): the routing table or an ICMP reply says there is no path.",
    "### Netfilter: filtering and NAT in the kernel",
    "Netfilter is the packet-processing framework inside the Linux kernel. Packets pass through five **hooks**: `prerouting` (just arrived, before the routing decision), `input` (for a local socket), `forward` (routed through this host, as for containers behind a bridge), `output` (generated locally) and `postrouting` (about to leave). Rules attached to a hook are grouped in **chains** inside **tables** (`filter` for accept/drop, `nat` for address rewriting). Within a chain, rules are checked in order and the **first matching rule with a verdict decides**; if none matches, the chain's **policy** applies. The connection-tracking module (`conntrack`) remembers flows, so a rule like \"accept established\" lets replies through and NAT is applied consistently to every packet of a connection.",
    "`iptables` is the classic command-line tool; `nftables` (`nft`) is its successor with one syntax for IPv4, IPv6 and more. On current distributions the `iptables` command is often `iptables-nft`, a compatibility layer writing nftables rules. Docker publishes ports with `DNAT` rules, and kube-proxy implements Services in iptables, IPVS or nftables mode: the same kernel machinery.",
    fence(`table inet filter {
	chain input {
		type filter hook input priority filter; policy drop;
		ct state established,related accept
		iif "lo" accept
		ip saddr 10.0.0.0/8 tcp dport 22 accept
		tcp dport { 80, 443 } accept
	}
}`, 'nft'),
    "This nftables ruleset drops all inbound traffic by default, but accepts replies to connections the host started, loopback traffic, SSH from the private network and HTTP(S) from anywhere. The `iptables` equivalent of the last rule is `iptables -A INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT`.",
  ),
  tradeoffs: md(
    "### Bind to everything or to one address?",
    "Binding `:8080` makes the service reachable on every interface, which is what you want inside a container (the published port or pod IP arrives on `eth0`, not on loopback) and dangerous on a multi-homed host where `eth1` faces the internet. Binding `127.0.0.1` is the safe default for admin and debug endpoints (`pprof`, metrics you scrape locally) and for sidecar-only traffic, and the classic bug for a service in a container. Decide per listener, not per process: many Go services run the API on `:8080` and `pprof` on `127.0.0.1:6060`.",
    "### Drop or reject?",
    "A `drop` rule gives an attacker no information and makes scanners wait, but also makes legitimate misconfigured clients hang until their timeout. A `reject` rule fails fast with a clear error. Internal networks often prefer `reject` for faster failure detection; internet-facing edges usually `drop`.",
    "### iptables vs nftables",
    "iptables rules are evaluated linearly, which becomes slow with tens of thousands of rules (a large Kubernetes cluster in iptables mode creates rules per Service and endpoint). nftables has native sets and maps that match in roughly constant time and updates rulesets atomically; IPVS mode and eBPF dataplanes (Cilium) are other answers to the same scaling problem. iptables is still everywhere; learn to read both.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `listening, kernel chose a port: true
second listen: true
dial closed port refused: true
dials completed before any Accept: 3
conn 1: server local port = listen port: true, peer port = client's port: true
conn 2: server local port = listen port: true, peer port = client's port: true
conn 3: server local port = listen port: true, peer port = client's port: true`,
  },
  walkthrough: [
    { lines: [12, 20], text: "Listening on port 0 asks the kernel for any free port, the standard trick for tests. The listener is a socket bound to `127.0.0.1`, so only processes in the same network namespace can connect." },
    { lines: [22, 24], text: "A second `Listen` on the same address and port fails with `EADDRINUSE`: one listening socket per address:port (unless both opt into `SO_REUSEPORT`). This is the \"old instance still running\" error." },
    { lines: [26, 31], text: "We grab a free port and close it, so nothing listens there. The kernel answers the SYN with a RST and `Dial` fails immediately with `ECONNREFUSED`. A firewall `drop` would instead make the dial hang until a timeout." },
    { lines: [33, 43], text: "Three clients connect **before the server has called `Accept` even once**, and all three `Dial`s succeed. The kernel completed the handshakes and parked the connections in the listener's accept queue. If that queue were full, new handshakes would stall instead." },
    { lines: [45, 56], text: "`Accept` takes connections off the queue in order. Each is a new socket and file descriptor whose local port is the listener's port; its remote port is the client's ephemeral port. The 4-tuple is what keeps thousands of connections on port 8080 apart." },
  ],
  failureExperiment: {
    spec: { kind: 'net', props: { scenario: 'tcp-handshake' } },
    instructions: md(
      "**In the simulation:** enable the lost segment and step through. A lost segment is recovered only after the retransmission timeout, so one dropped packet costs a full RTO, not one RTT. That is also how a client experiences a full accept queue or a firewall `drop`: silence and retries, then a timeout, never a fast error.",
      "**In the Go example (real execution):**",
      "1. Change line 14 to listen on `\"127.0.0.2:0\"`, then after line 20 dial `127.0.0.1` with the listener's port and print the error: `_, err = net.Dial(\"tcp\", \"127.0.0.1:\"+strconv.Itoa(port(ln.Addr())))` (add `strconv` to the imports). It is refused: the listener is bound to one loopback address only. That is the container bug where the server binds `127.0.0.1` and the published port reaches `eth0`.\n2. Restore line 14 and call `ln.Close()` just before the second `Listen` (line 23): it now succeeds, because the address is free again. (The later steps then fail, since the original listener is gone.)",
      "Why: the kernel matches an incoming SYN to a listening socket by exact destination address and port (or a wildcard bind). No matching socket means RST, while the absence of any answer points to routing or filtering.",
    ),
  },
  production: md(
    "### A debugging order for \"cannot connect\"",
    "1. Is it listening, and on which address? `ss -ltnp` (look for `127.0.0.1:8080` vs `0.0.0.0:8080` / `*:8080`).\n2. Refused or timed out? Refused: wrong port or bind address. Timeout: routing or a firewall.\n3. Which route is used? `ip route get <dst>`.\n4. Which rules see it? `nft list ruleset` or `iptables -S` / `iptables -t nat -S`; counters show which rule matched.\n5. Is the accept queue overflowing? `ss -ltn` (`Recv-Q` near `Send-Q`) and `nstat -az TcpExtListenOverflows`.\n6. Inside a container or pod, run the same commands **in its network namespace** (`nsenter -t <pid> -n`, or an ephemeral debug container), because it has its own interfaces, routes and sockets.",
    "### Settings that matter for Go services",
    "- Listen on `:PORT` in containers; keep admin endpoints on `127.0.0.1` or behind auth.\n- Reuse outbound connections (one shared `http.Client`, keep-alive on) so you do not exhaust ephemeral ports or fill conntrack tables.\n- Set `http.Server` timeouts (`ReadHeaderTimeout`, `IdleTimeout`) so idle or slow clients do not hold sockets forever.\n- On busy hosts, watch the conntrack table (`nf_conntrack_count` vs `nf_conntrack_max`): when it is full, new connections are dropped, which looks like random timeouts.",
  ),
  mistakes: [
    {
      title: 'Listening on 127.0.0.1 inside a container',
      wrong: `srv := &http.Server{Addr: "127.0.0.1:8080", Handler: mux}`,
      right: `srv := &http.Server{Addr: ":8080", Handler: mux}`,
      explanation: "A container has its own network namespace. Traffic from a published port or from other pods arrives on the container's `eth0`, not on its loopback, so a loopback-only listener refuses it (`connection refused` or `connection reset` from outside) while `curl localhost:8080` inside the container works. Bind all interfaces in containers.",
    },
    {
      title: 'Reading "connection refused" as "the server is overloaded"',
      explanation: "Refused means a RST: no socket is listening on that address and port, or a `reject` rule fired. Overload (a full accept queue) or a `drop` rule shows up as connect **timeouts** and SYN retransmissions. Telling the two apart points you at configuration vs capacity.",
    },
    {
      title: 'Expecting a broad rule to win over an earlier narrow one',
      wrong: `iptables -A INPUT -p tcp --dport 22 -j DROP
iptables -A INPUT -s 10.0.0.0/8 -p tcp --dport 22 -j ACCEPT`,
      right: `iptables -A INPUT -s 10.0.0.0/8 -p tcp --dport 22 -j ACCEPT
iptables -A INPUT -p tcp --dport 22 -j DROP`,
      explanation: "Netfilter evaluates a chain top to bottom and the first rule with a verdict wins; there is no \"most specific rule\" logic as in routing. The second rule in the wrong version never matches. (Routing tables are the opposite: longest prefix wins regardless of order.)",
    },
  ],
  bestPractices: [
    "Check the bind address first when something is unreachable: ss -ltnp shows exactly what listens where.",
    "Distinguish refused (nothing listening / reject) from timed out (drop, routing, overload); they have different fixes.",
    "Use ip route get to ask the kernel which route and source address it will use.",
    "Keep firewall chains ordered from specific to general with a default-deny policy, and accept established connections early.",
    "Reuse connections from Go clients and set server timeouts, so sockets, ephemeral ports and conntrack entries are not wasted.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "The routing table has `default via 10.0.0.1 dev eth0`, `10.244.0.0/16 via 10.0.0.12 dev eth0` and `10.244.1.0/24 dev cni0`. Where does a packet to `10.244.1.20` go?",
      options: [
        'To the default gateway 10.0.0.1, because the default route is listed first',
        'To 10.0.0.12, because 10.244.0.0/16 matches',
        'Directly out of cni0, because 10.244.1.0/24 is the longest matching prefix',
        'It is dropped because three routes match',
      ],
      answer: 2,
      explanation: "Routing uses the **longest prefix match**: all three routes contain 10.244.1.20, and /24 is the most specific. Order in the table does not matter. (Netfilter chains are the opposite: order matters, first match wins.)",
    },
    {
      kind: 'mcq',
      prompt: "Clients of a Go API intermittently see 1–3 second connection delays, never errors from the server, and `nstat` shows `TcpExtListenOverflows` rising. What is happening?",
      options: [
        'The firewall rejects some packets',
        'The accept queue is full, so the kernel drops completed handshakes and clients retransmit their SYN or final ACK',
        'The service listens on 127.0.0.1',
        'The ephemeral port range on the server is exhausted',
      ],
      answer: 1,
      explanation: "When the accept queue is full the kernel drops the connection attempt instead of answering with an error; the client's TCP retransmits after a timeout (about one second initially), which appears as connect latency. Look for a process that stalls (CPU throttling, long pauses) or a backlog capped low by `somaxconn`.",
    },
    {
      kind: 'predict',
      prompt: "What does this program print?",
      code: `package main

import (
	"fmt"
	"net/netip"
)

func main() {
	p := netip.MustParsePrefix("10.244.0.0/16")
	fmt.Println(p.Contains(netip.MustParseAddr("10.244.3.4")))
	fmt.Println(p.Contains(netip.MustParseAddr("10.245.0.1")))
	fmt.Println(p.Bits(), netip.MustParsePrefix("0.0.0.0/0").Bits())
}`,
      answer: `true
false
16 0`,
      explanation: "A /16 fixes the first 16 bits (10.244), so 10.244.3.4 is inside and 10.245.0.1 is not. The default route 0.0.0.0/0 has zero prefix bits, which is why every more specific route beats it in a longest-prefix match.",
    },
    {
      kind: 'findbug',
      prompt: "This nftables chain is meant to allow only HTTPS and SSH from the office network, but SSH from the office is blocked. Which line is the problem?",
      code: `table inet filter {
	chain input {
		type filter hook input priority filter; policy accept;
		ct state established,related accept
		tcp dport 443 accept
		tcp dport 22 drop
		ip saddr 198.51.100.0/24 tcp dport 22 accept
		drop
	}
}`,
      bugLines: [6],
      explanation: "Rules are evaluated in order and the first verdict wins, so line 6 drops every SSH packet before line 7 is reached. Swap them (or delete line 6, since the final `drop` already handles everyone else). Setting `policy drop` instead of the trailing `drop` rule would also be clearer.",
    },
  ],
  exercises: [
    {
      id: 'b6-linux-networking-ex1',
      title: 'Longest-prefix route lookup',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Lookup(table, dst)`, the decision the kernel makes for every outgoing packet: among the routes whose `Prefix` contains `dst`, return the one with the **longest** prefix (on a tie, the earlier route). Return `ok == false` if no route matches. `Via` is the next-hop gateway; the zero `netip.Addr` means directly connected.",
        "The tests use the routing table of a Kubernetes node: a default route, the node subnet, the cluster pod CIDR via another node, this node's pod subnet on `cni0` and Docker's bridge.",
      ),
      starter: routeStarter,
      solution: routeSolution,
      hints: [
        "`netip.Prefix` has `Contains(addr)` and `Bits()`.",
        "Track the best prefix length seen so far, starting at -1 so that a /0 default route still counts as a match.",
        "Use a strict `>` comparison so the earlier route wins a tie.",
      ],
      check: { type: 'test', testCode: routeTest },
      expectedOutputDescription: "`go test` passes `TestLookup` and `TestNoRoute`.",
    },
    {
      id: 'b6-linux-networking-ex2',
      title: 'Evaluate a firewall chain',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Model a netfilter chain. A `Rule` matches a `Packet` when every set field matches: `Src` (the zero `netip.Prefix` matches any source), `Proto` (`\"\"` matches any) and `DPort` (0 matches any). Implement `Evaluate(chain, policy, p)`: the **first** matching rule decides and its index is returned; if none matches, return the chain's `policy` and -1.",
        "Note how this differs from the previous exercise: order, not specificity, decides.",
      ),
      starter: fwStarter,
      solution: fwSolution,
      hints: [
        "Write a `matches(p Packet) bool` method on `Rule`.",
        "`Prefix.IsValid()` is false for the zero `netip.Prefix`.",
        "Return as soon as a rule matches.",
      ],
      check: { type: 'test', testCode: fwTest },
      expectedOutputDescription: "`go test` passes `TestEvaluate` and `TestPolicy`.",
    },
  ],
  realWorld: md(
    "- **Kubernetes nodes** have exactly the routing shape used in the exercise: a pod subnet per node on a local bridge or veth devices, and routes (or an overlay) to other nodes' pod subnets, configured by the CNI plugin.\n- **Docker and kube-proxy** program netfilter: Docker adds `DNAT` rules for published ports and `MASQUERADE` for outbound traffic; kube-proxy turns each Service into NAT rules in iptables or nftables mode, or into IPVS virtual servers.\n- **Listen backlog defaults**: the `listen(2)` and `tcp(7)` man pages document the backlog, `somaxconn` and the SYN queue; Linux 5.4 raised the default `somaxconn` from 128 to 4096.\n- **nftables** is the default firewall framework on current Debian and RHEL releases, with `iptables-nft` providing the old command syntax on top (nftables wiki).",
  ),
  goConnection: {
    lessons: ['l5-net-http-server-config', 'l5-net-http-handlers', 'l7-communication-resilience', 'l7-debugging-live'],
    note: md(
      "Go's `net` package maps directly onto these concepts: `net.Listen` is socket + bind + listen (with `somaxconn` as the backlog), `Accept` pops the accept queue, `net.Dial` errors wrap `syscall` errnos you can test with `errors.Is(err, syscall.ECONNREFUSED)`, and `net/netip` gives allocation-free addresses and prefixes for routing-style logic. The Level 5 server-configuration lesson covers the `http.Server` timeouts that keep sockets from piling up.",
    ),
  },
  summary: [
    'Interfaces carry packets; the routing table picks a route by longest prefix match, and ip route get shows the decision.',
    'The bind address decides who can connect: 127.0.0.1 is same-namespace only, :PORT is every interface.',
    'A connection is a 4-tuple; every accepted connection is its own socket and file descriptor.',
    'The kernel completes handshakes into an accept queue sized by the backlog (capped by somaxconn); overflow causes delays, not errors.',
    'Refused means nothing listens (RST); timed out means drop, routing or overload.',
    'Netfilter hooks run ordered chains of rules where the first verdict wins; iptables and nftables program it, and Docker and kube-proxy rely on it for NAT.',
  ],
  furtherReading: [
    { title: 'ip-route(8) — Linux manual page', url: 'https://man7.org/linux/man-pages/man8/ip-route.8.html', kind: 'official' },
    { title: 'listen(2) — Linux manual page (backlog, somaxconn)', url: 'https://man7.org/linux/man-pages/man2/listen.2.html', kind: 'official' },
    { title: 'tcp(7) — Linux manual page', url: 'https://man7.org/linux/man-pages/man7/tcp.7.html', kind: 'official' },
    { title: 'ss(8) — Linux manual page', url: 'https://man7.org/linux/man-pages/man8/ss.8.html', kind: 'official' },
    { title: 'nftables wiki: Netfilter hooks', url: 'https://wiki.nftables.org/wiki-nftables/index.php/Netfilter_hooks', kind: 'official' },
    { title: 'net/netip package documentation', url: 'https://pkg.go.dev/net/netip', kind: 'package' },
  ],
  thinking: {
    model:
      "A packet's journey is a series of lookups: which interface, which route, which firewall rule, which listening socket. When something 'cannot connect', find the lookup that gave the wrong answer instead of guessing at the application.",
    questions: [
      'Is anything listening on that address and port, and on which interface (127.0.0.1 or all)?',
      'Did the client get a refusal (RST) or a timeout (silence)?',
      'Which route will the kernel pick for this destination?',
      "Is a firewall or NAT rule earlier in the chain deciding the packet's fate?",
      'Is the accept queue overflowing under load, making connects slow rather than failed?',
    ],
    approach: [
      'Confirm the listener with ss -ltnp: correct port, correct bind address, correct network namespace.',
      'Classify the failure: refused points at no listener; timeout points at routing, filtering or overload.',
      'Ask the kernel directly with ip route get DEST to see the chosen route and source address.',
      'Read the relevant firewall chains in order; the first matching verdict wins.',
      'Under load, check listen queue overflow counters and the backlog and somaxconn settings.',
    ],
    rulesOfThumb: [
      'Inside a container, listen on all interfaces (:8080), not 127.0.0.1.',
      'Refused is usually a configuration problem; timeouts are usually a path problem.',
      'Longest prefix match wins; a more specific route beats the default route.',
      'Put narrow rules before broad ones; order matters more than intent.',
    ],
    misconceptions: [
      {
        myth: 'Connection refused means the server is overloaded.',
        reality: 'It means nothing accepted on that port; overload usually shows as slow connects or timeouts.',
      },
      {
        myth: 'Listening on localhost is a safe default everywhere.',
        reality: "In a container, localhost is the container's own namespace, so nothing outside can reach it.",
      },
    ],
    models: ['follow-one-request', 'boundaries-and-contracts', 'change-one-thing'],
  },
}
