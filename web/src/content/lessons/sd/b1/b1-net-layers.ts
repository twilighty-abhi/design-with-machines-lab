import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-net-layers',
	moduleId: 'b1-m2-networking',
	title: 'Network layers, IP and ports',
	minutes: 14,
	glossary: ['sd-tcp', 'sd-udp', 'sd-l4-vs-l7', 'sd-nat', 'sd-load-balancer'],
	objectives: [
		'Map the OSI and TCP/IP models and say what each layer adds',
		'Explain how IP addresses, subnets and routing get a packet to a machine',
		'Explain how ports (and the connection 5-tuple) get data to the right socket in the right process',
		'Reason about encapsulation overhead and MTU',
	],
	skills: ['cs-foundations', 'networking'],
	intro: `Sending bytes to a program on another machine is split into **layers**, each solving one problem and relying on the one below:

- **Link** (Ethernet, Wi-Fi): move a frame to the next device on the same local network, addressed by MAC address.
- **Internet** (IP): move a packet across many networks to the right **machine**, addressed by IP address. Routers forward hop by hop; delivery is best-effort — packets can be lost, duplicated or reordered.
- **Transport** (TCP, UDP): deliver data to the right **process**, addressed by **port**. TCP adds reliability and ordering; UDP adds almost nothing.
- **Application** (HTTP, DNS, TLS, gRPC…): what the bytes mean.

Each layer wraps the one above in its own header — **encapsulation** — and the receiver unwraps in reverse. Your Go code lives at the top: \`net.Dial("tcp", "10.0.0.5:5432")\` names an IP (layer 3) and a port (layer 4), and the kernel does the rest.`,
	analogy: `Sending a letter to someone in a large office building. The **street address** (IP) gets it to the building; postal sorting centers (routers) each just pass it one step closer. The **room number** (port) gets it to the right desk (process) inside. The **envelope inside an envelope**: your letter (HTTP) goes in an envelope with the room number (TCP), which goes in an envelope with the street address (IP), which rides in the mail van for one leg of the trip (Ethernet frame) — a new van for every leg, same inner envelopes.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'osi-layers' } },
		caption: `Step a message down the sender's stack (each layer adds a header), across the wire, and up the receiver's stack (each layer strips its header). A **model**: real headers have more fields, and the 7-layer OSI model is a teaching reference — the Internet actually runs the 4-layer TCP/IP model.`,
	},
	internals: `### OSI vs TCP/IP
The OSI model has 7 layers (physical, data link, network, transport, session, presentation, application). The Internet's TCP/IP model ([RFC 1122](https://www.rfc-editor.org/rfc/rfc1122)) folds them into link, internet, transport and application. Engineers still say "L4 load balancer" (works on TCP/UDP + ports) and "L7 load balancer" (understands HTTP) using OSI numbering.

### IP addressing and routing
- **IPv4** addresses are 32 bits (\`192.168.1.42\`); **IPv6** addresses are 128 bits (\`2001:db8::1\`) ([RFC 791](https://www.rfc-editor.org/rfc/rfc791), [RFC 8200](https://www.rfc-editor.org/rfc/rfc8200)).
- A **prefix** (CIDR) like \`192.168.1.0/24\` means "the first 24 bits are the network". A host checks: is the destination inside my subnet? Then deliver directly on the link (ARP/NDP finds the MAC). Otherwise send to the **default gateway**.
- Routers forward by **longest-prefix match**: the most specific route containing the destination wins. Each hop decrements the packet's TTL / hop limit so loops can't run forever.
- **Private ranges** (\`10.0.0.0/8\`, \`172.16.0.0/12\`, \`192.168.0.0/16\`, [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918)) are not routed on the public Internet; **NAT** rewrites them to a public address at the edge. \`127.0.0.0/8\` and \`::1\` are **loopback**: packets never leave the machine.

### Ports and sockets
- A port is a 16-bit number (0–65535). Servers **listen** on a well-known or configured port (443 for HTTPS, 5432 for PostgreSQL — see the IANA registry); clients get an **ephemeral** port chosen by the OS.
- A TCP connection is identified by the **5-tuple**: protocol, source IP, source port, destination IP, destination port. That is how one server port can hold thousands of connections: each has a different client IP:port.
- Only one socket can normally listen on a given IP:port; a second bind fails with "address already in use".

### Encapsulation and MTU
Ethernet carries at most 1500 bytes of payload per frame (the **MTU**) by default. Subtract a 20-byte IPv4 header (40 for IPv6) and a 20-byte TCP header and you get at most 1460 (or 1440) bytes of application data per packet — the TCP **MSS**. Tunnels (VPNs, some overlay networks) add headers and shrink it further; mismatched MTUs cause the classic "small requests work, large ones hang" bug.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Layer 4 vs layer 7 in a typical deployment',
				design: {
					nodes: [
						{ id: 'c', kind: 'client', label: 'Client 198.51.100.7:51514', x: 90, y: 300 },
						{ id: 'lb', kind: 'load-balancer', label: 'L4 load balancer :443', x: 330, y: 300, config: { layer: 4, sees: 'IP + port only' } },
						{ id: 'rp', kind: 'reverse-proxy', label: 'L7 proxy (TLS, HTTP routing)', x: 570, y: 300, replicas: 2, config: { layer: 7, sees: 'HTTP method, path, headers' } },
						{ id: 'api', kind: 'go-service', label: 'Go API 10.0.2.15:8080', x: 820, y: 200, replicas: 3 },
						{ id: 'adm', kind: 'go-service', label: 'Admin 10.0.2.20:9090', x: 820, y: 420 },
					],
					edges: [
						{ id: 'e1', from: 'c', to: 'lb', protocol: 'tcp', label: 'TCP to public IP:443' },
						{ id: 'e2', from: 'lb', to: 'rp', protocol: 'tcp' },
						{ id: 'e3', from: 'rp', to: 'api', protocol: 'http', label: '/api/*' },
						{ id: 'e4', from: 'rp', to: 'adm', protocol: 'http', label: '/admin/*' },
					],
					flows: [
						{
							id: 'f1',
							name: 'GET /api/orders',
							steps: [
								{ edge: 'e1', note: 'The client only knows a public IP and port 443.' },
								{ edge: 'e2', note: 'L4: picks a backend by the connection 5-tuple; never looks inside the bytes.' },
								{ edge: 'e3', note: 'L7: terminates TLS, reads the path, routes /api to the private-IP Go service on port 8080.' },
								{ edge: 'e3', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Public IP and port outside, private IPs and service ports inside. Which layer a component works at decides what it can do: an L4 balancer can't route by URL path; an L7 proxy can, but must parse (and usually decrypt) every request.`,
	},
	tradeoffs: `- **L4 vs L7 load balancing**: L4 is simple and fast and protocol-agnostic (works for PostgreSQL, gRPC, anything over TCP) but can't route by path, retry a single HTTP request, or see headers. L7 can do all of that, but terminates TLS and costs more CPU per request.
- **IPv4 vs IPv6**: IPv4 is universal but addresses are scarce (hence NAT and its connection-tracking limits); IPv6 removes the scarcity but you must make sure every hop, firewall rule and log parser supports it. Most production systems run dual-stack.
- **Binding to 127.0.0.1 vs 0.0.0.0**: loopback-only is safe for local admin endpoints and sidecars; \`0.0.0.0\` / \`:8080\` is required to be reachable from other machines or other containers.`,
	example: {
		code: `package main

import (
	"bufio"
	"fmt"
	"net"
	"net/netip"
)

// serve accepts connections on ln and greets each with name.
func serve(ln net.Listener, name string) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return // listener closed
		}
		fmt.Fprintf(c, "hello from %s\\n", name)
		c.Close()
	}
}

func greet(addr string) string {
	c, err := net.Dial("tcp", addr)
	if err != nil {
		return err.Error() + "\\n"
	}
	defer c.Close()
	line, _ := bufio.NewReader(c).ReadString('\\n')
	return line
}

func main() {
	// Layer 3: same subnet (deliver directly) or not (send to the gateway)?
	mySubnet := netip.MustParsePrefix("192.168.1.0/24")
	for _, s := range []string{"192.168.1.42", "192.168.2.42", "203.0.113.10", "127.0.0.1"} {
		a := netip.MustParseAddr(s)
		next := "gateway 192.168.1.1"
		switch {
		case a.IsLoopback():
			next = "loopback interface"
		case mySubnet.Contains(a):
			next = "direct (same subnet)"
		}
		fmt.Printf("%-13s private=%-5v -> %s\\n", a, a.IsPrivate(), next)
	}

	// Layer 4: one IP address, two ports, two services.
	web, err := net.Listen("tcp", "127.0.0.1:0") // port 0: the OS picks a free port
	if err != nil {
		fmt.Println(err)
		return
	}
	defer web.Close()
	admin, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fmt.Println(err)
		return
	}
	defer admin.Close()
	go serve(web, "web")
	go serve(admin, "admin")
	wa := web.Addr().(*net.TCPAddr)
	aa := admin.Addr().(*net.TCPAddr)
	fmt.Println("same IP:", wa.IP.Equal(aa.IP), "| different ports:", wa.Port != aa.Port)
	fmt.Print(greet(web.Addr().String()))
	fmt.Print(greet(admin.Addr().String()))

	// Addresses are host:port; IPv6 hosts need brackets.
	host, port, _ := net.SplitHostPort("[2001:db8::1]:443")
	fmt.Println("host:", host, "port:", port)

	// Encapsulation: 1500-byte Ethernet MTU minus IP and TCP headers.
	const mtu, ipv4, ipv6, tcp = 1500, 20, 40, 20
	fmt.Println("TCP payload per packet (IPv4):", mtu-ipv4-tcp)
	fmt.Println("TCP payload per packet (IPv6):", mtu-ipv6-tcp)
	const mib = 1 << 20
	mss := mtu - ipv4 - tcp
	fmt.Println("packets for 1 MiB over IPv4:", (mib+mss-1)/mss)
}
`,
		runnable: true,
		expectedOutput: `192.168.1.42  private=true  -> direct (same subnet)
192.168.2.42  private=true  -> gateway 192.168.1.1
203.0.113.10  private=false -> gateway 192.168.1.1
127.0.0.1     private=false -> loopback interface
same IP: true | different ports: true
hello from web
hello from admin
host: 2001:db8::1 port: 443
TCP payload per packet (IPv4): 1460
TCP payload per packet (IPv6): 1440
packets for 1 MiB over IPv4: 719`,
	},
	walkthrough: [
		{ lines: [10, 30], text: '`serve` is a minimal TCP server loop; `greet` is a minimal client. `net.Dial("tcp", "ip:port")` is the whole layer 3 + 4 address: which machine, which socket.' },
		{ lines: [33, 45], text: 'The decision every host makes for every packet: if the destination is inside my prefix, deliver on the local link; otherwise hand it to the default gateway. `netip.Prefix.Contains` does the bit comparison. `203.0.113.10` is a documentation address (RFC 5737), so it is not private.' },
		{ lines: [47, 61], text: 'Listening on port `0` asks the OS for any free port — handy in tests. Both listeners share IP 127.0.0.1 but get different ports.' },
		{ lines: [62, 66], text: 'Dialing each port reaches a different server: the kernel demultiplexes incoming TCP segments to sockets by the connection 5-tuple (protocol, src IP, src port, dst IP, dst port).' },
		{ lines: [68, 70], text: '`net.SplitHostPort` (and its inverse `net.JoinHostPort`) handle IPv6 brackets correctly. Never build addresses with `host + ":" + port`.' },
		{ lines: [72, 78], text: 'Encapsulation overhead: with a 1500-byte MTU, each IPv4 packet carries at most 1460 bytes of TCP payload, so 1 MiB needs 719 packets (ceiling division) — before counting ACKs, retransmits or TLS record overhead.' },
	],
	failureExperiment: {
		instructions: `Break the layers on purpose in the playground (all on loopback, so it runs in the sandbox):

1. **Port conflict.** After \`web\` is created, try \`net.Listen("tcp", web.Addr().String())\` again and print the error. You get \`bind: address already in use\`: one IP:port, one listener.
2. **Nobody listening.** Close \`admin\` before calling \`greet(admin.Addr().String())\`. The error is \`connect: connection refused\`: the machine (layer 3) was reachable, but no socket listens on that port (layer 4), so the kernel answers with a TCP reset.
3. **Wrong interface.** Think it through: a container's server listens on \`127.0.0.1:8080\`. Why can't a different container reach it, even with the right IP? (Loopback is per network namespace; bind \`:8080\` instead.)

Contrast refused (fast, the host said no) with a **timeout** (silence — a firewall dropping packets or a host that is down). They point at different layers and different fixes.`,
	},
	production: `- **Bind addresses deliberately**: \`:8080\` (all interfaces) for the service port, \`127.0.0.1\` for debug/pprof endpoints unless they are protected.
- **Ephemeral port exhaustion**: a client making many short-lived connections to one destination can run out of source ports (connections linger in TIME_WAIT). Reuse connections (HTTP keep-alive, pools).
- **MTU problems** show up as hangs on large payloads through VPNs/overlays. Know your path MTU.
- **NAT and conntrack** tables have limits; very high connection churn through NAT gateways can exhaust them.
- **Security groups / firewalls** operate on IPs and ports (L3/L4); a "timeout" from a new service is very often a missing firewall rule.`,
	mistakes: [
		{
			title: 'Building host:port strings by concatenation',
			wrong: `addr := host + ":" + port // breaks for IPv6: "2001:db8::1:443"`,
			right: `addr := net.JoinHostPort(host, port) // "[2001:db8::1]:443"`,
			explanation: 'IPv6 addresses contain colons, so they must be bracketed in host:port form. `net.JoinHostPort` and `net.SplitHostPort` do this correctly.',
		},
		{
			title: 'Listening on loopback inside a container',
			wrong: `http.ListenAndServe("127.0.0.1:8080", mux)`,
			right: `http.ListenAndServe(":8080", mux) // all interfaces in the container's network namespace`,
			explanation: 'Each container has its own network namespace and its own loopback. A server bound to 127.0.0.1 is unreachable from outside the container, even via a published port.',
		},
		{
			title: 'Confusing "connection refused" with "timeout"',
			explanation: '**Refused** means the host answered with a reset: nothing is listening on that port (wrong port, process down). A **timeout** means no answer at all: a firewall dropping packets, a wrong IP, a dead host, or a routing problem. Debug them at different layers.',
		},
	],
	bestPractices: [
		'Use `net/netip` (`Addr`, `Prefix`) for IP logic: comparable, allocation-free value types.',
		'Use `net.JoinHostPort` / `net.SplitHostPort` for addresses; support IPv6 from day one.',
		'Use port `0` in tests to get a free port, and read the real address back from `Listener.Addr()`.',
		'Know which layer each component operates at (L4 vs L7) before choosing it.',
		'When debugging connectivity, go bottom-up: IP reachability, then port open, then TLS, then HTTP.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A single server listening on port 443 has 10,000 open TCP connections. What lets the kernel tell those connections apart?',
			options: [
				'The server port number',
				'The 5-tuple: protocol, source IP, source port, destination IP, destination port',
				'The MAC address of each client',
				'A connection ID inside the HTTP headers',
			],
			answer: 1,
			explanation: 'All connections share the destination IP:port; they differ by client IP and/or client (ephemeral) port. MAC addresses only matter on the local link and change at every hop.',
		},
		{
			kind: 'mcq',
			prompt: 'Which component can route requests by URL path (`/api` vs `/admin`)?',
			options: ['An L3 router', 'An L4 load balancer', 'An L7 reverse proxy', 'A network switch'],
			answer: 2,
			explanation: 'Only something that parses HTTP (layer 7) can see the path. L4 sees IPs and ports; L3 sees IPs; a switch sees MAC addresses.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import (
	"fmt"
	"net/netip"
)

func main() {
	p := netip.MustParsePrefix("10.1.0.0/16")
	for _, s := range []string{"10.1.255.1", "10.2.0.1", "10.1.0.0"} {
		fmt.Print(p.Contains(netip.MustParseAddr(s)), " ")
	}
	fmt.Println(p.Bits())
}
`,
			answer: 'true false true 16',
			explanation: '`/16` fixes the first two octets (10.1). `10.1.255.1` and `10.1.0.0` are inside; `10.2.0.1` is not. `Bits()` is the prefix length.',
		},
		{
			kind: 'findbug',
			prompt: 'This service runs in a container with port 8080 published, but nothing outside the container can reach it. Click the bug.',
			code: `package main

import (
	"log"
	"net/http"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("ok"))
	})
	log.Fatal(http.ListenAndServe("127.0.0.1:8080", mux))
}
`,
			bugLines: [13],
			explanation: 'Binding to 127.0.0.1 accepts only connections from inside the container\'s own network namespace. Use `":8080"` to listen on all interfaces.',
		},
	],
	exercises: [
		{
			id: 'b1-layers-lpm',
			title: 'Longest-prefix match',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: 'Routers choose the **most specific** route that contains the destination. Implement `NextHop(table []Route, dst netip.Addr) (string, bool)`: return the `Via` of the matching route with the longest prefix, and `true`; return `"", false` if no route matches. If two matching routes have the same length, the one listed first wins.',
			starter: `package main

import (
	"fmt"
	"net/netip"
)

type Route struct {
	Prefix netip.Prefix
	Via    string
}

func NextHop(table []Route, dst netip.Addr) (string, bool) {
	// TODO
	return "", false
}

func main() {
	table := []Route{
		{netip.MustParsePrefix("0.0.0.0/0"), "isp"},
		{netip.MustParsePrefix("10.0.0.0/8"), "corp"},
		{netip.MustParsePrefix("10.20.0.0/16"), "lab"},
	}
	fmt.Println(NextHop(table, netip.MustParseAddr("10.20.3.4")))
}
`,
			solution: `package main

import (
	"fmt"
	"net/netip"
)

type Route struct {
	Prefix netip.Prefix
	Via    string
}

func NextHop(table []Route, dst netip.Addr) (string, bool) {
	best := -1
	via := ""
	for _, r := range table {
		if r.Prefix.Contains(dst) && r.Prefix.Bits() > best {
			best, via = r.Prefix.Bits(), r.Via
		}
	}
	return via, best >= 0
}

func main() {
	table := []Route{
		{netip.MustParsePrefix("0.0.0.0/0"), "isp"},
		{netip.MustParsePrefix("10.0.0.0/8"), "corp"},
		{netip.MustParsePrefix("10.20.0.0/16"), "lab"},
	}
	fmt.Println(NextHop(table, netip.MustParseAddr("10.20.3.4")))
}
`,
			hints: [
				'`r.Prefix.Contains(dst)` tells you whether a route applies; `r.Prefix.Bits()` is its length.',
				'Track the best length seen so far, starting at -1 so that a `/0` default route still counts as a match.',
				'Use `>` rather than `>=` so the first of two equal-length routes wins. An IPv6 destination never matches an IPv4 prefix, so it falls through to "no route" unless there is an IPv6 route.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"net/netip"
	"testing"
)

func TestNextHop(t *testing.T) {
	table := []Route{
		{netip.MustParsePrefix("0.0.0.0/0"), "isp"},
		{netip.MustParsePrefix("10.0.0.0/8"), "corp"},
		{netip.MustParsePrefix("10.20.0.0/16"), "lab"},
		{netip.MustParsePrefix("10.20.30.0/24"), "rack"},
		{netip.MustParsePrefix("10.20.30.0/24"), "rack-dup"},
		{netip.MustParsePrefix("2001:db8::/32"), "v6-doc"},
	}
	cases := []struct {
		dst, want string
		ok        bool
	}{
		{"10.20.30.40", "rack", true},
		{"10.20.31.1", "lab", true},
		{"10.99.0.1", "corp", true},
		{"8.8.8.8", "isp", true},
		{"2001:db8::1", "v6-doc", true},
		{"2001:db9::1", "", false},
	}
	for _, c := range cases {
		got, ok := NextHop(table, netip.MustParseAddr(c.dst))
		if got != c.want || ok != c.ok {
			t.Errorf("NextHop(%s) = %q, %v; want %q, %v", c.dst, got, ok, c.want, c.ok)
		}
	}
	if got, ok := NextHop(nil, netip.MustParseAddr("10.0.0.1")); got != "" || ok {
		t.Errorf("empty table: got %q, %v; want \\"\\", false", got, ok)
	}
}
`,
			},
			expectedOutputDescription: '`10.20.3.4` matches `/0`, `/8` and `/16`; the `/16` (`lab`) wins.',
		},
	],
	realWorld: `- Cloud VPCs expose exactly these concepts: subnets are CIDR prefixes, route tables use longest-prefix match, and security groups filter on IP, protocol and port.
- The IANA [Service Name and Port Number Registry](https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.xhtml) is the authoritative list of well-known ports (80 http, 443 https, 53 domain, 5432 postgresql).
- Generic pattern: public traffic hits an L4 or L7 load balancer on a public IP; everything behind it uses private (RFC 1918) addresses and arbitrary service ports.`,
	goConnection: {
		lessons: ['l3-http-server-config', 'l3-http-client-basics', 'l2-structs', 'l2-errors'],
		note: `Go's \`net\` package maps one-to-one onto these layers: \`net.Listen\`/\`net.Dial\` give you transport sockets, \`net/netip\` models addresses and prefixes as small comparable values, and \`net/http\` builds layer 7 on top. Network errors are ordinary Go errors — \`errors.Is(err, syscall.ECONNREFUSED)\` lets you tell refused from timeout.`,
	},
	summary: [
		'Layers: link (next hop), internet/IP (which machine), transport/ports (which process), application (what it means).',
		'Hosts deliver directly within their subnet and send everything else to a gateway; routers use longest-prefix match.',
		'Ports plus IPs (the 5-tuple) identify a connection; one listener per IP:port.',
		'Each layer adds a header: a 1500-byte MTU leaves 1460 bytes of TCP payload over IPv4.',
		'"L4" components see IPs and ports; "L7" components understand HTTP.',
	],
	furtherReading: [
		{ title: 'RFC 1122: Requirements for Internet Hosts — Communication Layers', url: 'https://www.rfc-editor.org/rfc/rfc1122', kind: 'spec' },
		{ title: 'RFC 1918: Address Allocation for Private Internets', url: 'https://www.rfc-editor.org/rfc/rfc1918', kind: 'spec' },
		{ title: 'net/netip package', url: 'https://pkg.go.dev/net/netip', kind: 'package' },
		{ title: 'MDN: IP address', url: 'https://developer.mozilla.org/en-US/docs/Glossary/IP_Address', kind: 'official' },
		{ title: 'MDN: Port', url: 'https://developer.mozilla.org/en-US/docs/Glossary/Port', kind: 'official' },
	],
	thinking: {
		model: 'Sending data is like posting a letter inside envelopes inside envelopes: each layer adds its own envelope with one address on it (next hop, machine, process, meaning) and only the matching layer at the other end opens it. When something breaks, ask which envelope has the wrong address.',
		questions: [
			'Which layer is failing: no link, no route to the IP, nothing listening on the port, or the application rejecting the request?',
			'Which IP and port is the service actually bound to (all interfaces, or loopback only)?',
			'Is the destination in my subnet, or does traffic go through a gateway, NAT or load balancer that rewrites addresses?',
			'Does this component make decisions on IPs and ports (L4) or on HTTP content (L7)?',
			'Could packet size (MTU) be the issue, with small requests working and large ones hanging?',
		],
		approach: [
			'Read the error as a layer signal: "no route to host" points at IP, "connection refused" means nothing listens on that port, a timeout means packets are dropped somewhere.',
			'Check bottom-up: name resolves, IP reachable, port open, TLS completes, HTTP answers.',
			'Write down the 5-tuple at each hop and note where NAT or a proxy changes it.',
			'Decide which layer a component needs to understand to do its job, and pick an L4 or L7 tool to match.',
		],
		rulesOfThumb: [
			'"Connection refused" is fast and means the host is reachable; a hang means something is silently dropping packets.',
			'A server in a container must listen on `:port` or `0.0.0.0:port`, not `127.0.0.1`, to be reached from outside.',
			'Build addresses with `net.JoinHostPort`, which handles IPv6 brackets; string concatenation does not.',
			'Use L4 balancing for raw speed and non-HTTP protocols; use L7 when you need routing on paths, headers or retries.',
		],
		misconceptions: [
			{ myth: 'An IP address identifies a server.', reality: 'Behind NAT, load balancers and shared hosts, one IP can front many machines and one machine can have many IPs; the port and the full 5-tuple decide which socket gets the data.' },
		],
		models: ['follow-one-request', 'boundaries-and-contracts', 'change-one-thing'],
	},
}
