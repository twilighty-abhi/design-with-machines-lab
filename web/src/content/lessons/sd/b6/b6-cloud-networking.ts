import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"encoding/binary"
	"fmt"
	"net/netip"
)

// subnet returns the i-th child prefix of length bits inside parent (IPv4).
func subnet(parent netip.Prefix, bits, i int) netip.Prefix {
	base := parent.Masked().Addr().As4()
	n := binary.BigEndian.Uint32(base[:]) + uint32(i)<<(32-bits)
	var out [4]byte
	binary.BigEndian.PutUint32(out[:], n)
	return netip.PrefixFrom(netip.AddrFrom4(out), bits)
}

// usable is the number of addresses you can assign in an AWS subnet:
// AWS reserves the first four and the last address of every subnet.
func usable(p netip.Prefix) int { return 1<<(32-p.Bits()) - 5 }

type rule struct {
	name   string
	source netip.Prefix
	port   uint16
}

// allowed: security groups are allow-lists; any matching rule permits.
func allowed(rules []rule, src netip.Addr, port uint16) string {
	for _, r := range rules {
		if r.source.Contains(src) && r.port == port {
			return "allow (" + r.name + ")"
		}
	}
	return "deny (no rule)"
}

func main() {
	vpc := netip.MustParsePrefix("10.0.0.0/16")
	tiers := []string{"public-a", "public-b", "app-a", "app-b", "data-a", "data-b"}
	subnets := map[string]netip.Prefix{}
	for i, name := range tiers {
		p := subnet(vpc, 20, i)
		subnets[name] = p
		fmt.Printf("%-9s %-14s %d usable\\n", name, p, usable(p))
	}

	appSG := []rule{
		{"from public subnets", subnets["public-a"], 8080},
		{"from public subnets", subnets["public-b"], 8080},
	}
	lb := netip.MustParseAddr("10.0.3.17")         // load balancer node in public-a
	db := netip.MustParseAddr("10.0.80.5")         // database in data-b
	internet := netip.MustParseAddr("203.0.113.9") // a host on the internet
	fmt.Println("lb  -> app:8080", allowed(appSG, lb, 8080))
	fmt.Println("lb  -> app:22  ", allowed(appSG, lb, 22))
	fmt.Println("db  -> app:8080", allowed(appSG, db, 8080))
	fmt.Println("net -> app:8080", allowed(appSG, internet, 8080))
}`

const subnetStarter = `package main

import (
	"errors"
	"fmt"
	"net/netip"
)

var ErrPlan = errors.New("invalid subnet plan")

// Subnets carves count consecutive child subnets of length bits out of the
// IPv4 prefix parent, starting at its first address. It returns an error
// wrapping ErrPlan if parent is not IPv4, if bits is not longer than
// parent's length or is greater than 32, or if count subnets do not fit.
func Subnets(parent netip.Prefix, bits, count int) ([]netip.Prefix, error) {
	// TODO: convert the base address to a uint32 (encoding/binary), then add
	// i * (size of one child) for each child.
	return nil, nil
}

// Usable returns how many addresses an AWS subnet of this size can assign:
// AWS reserves the first four and the last address in every subnet.
func Usable(p netip.Prefix) int {
	// TODO
	return 0
}

func main() {
	fmt.Println(Subnets(netip.MustParsePrefix("10.0.0.0/16"), 18, 4))
	fmt.Println(Usable(netip.MustParsePrefix("10.0.0.0/24")))
}
`

const subnetSolution = `package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"net/netip"
)

var ErrPlan = errors.New("invalid subnet plan")

// Subnets carves count consecutive child subnets of length bits out of the
// IPv4 prefix parent, starting at its first address. It returns an error
// wrapping ErrPlan if parent is not IPv4, if bits is not longer than
// parent's length or is greater than 32, or if count subnets do not fit.
func Subnets(parent netip.Prefix, bits, count int) ([]netip.Prefix, error) {
	if !parent.Addr().Is4() {
		return nil, fmt.Errorf("%w: %s is not IPv4", ErrPlan, parent)
	}
	if bits <= parent.Bits() || bits > 32 {
		return nil, fmt.Errorf("%w: /%d inside %s", ErrPlan, bits, parent)
	}
	if fit := uint64(1) << (bits - parent.Bits()); uint64(count) > fit {
		return nil, fmt.Errorf("%w: %d x /%d do not fit in %s (max %d)", ErrPlan, count, bits, parent, fit)
	}
	base := parent.Masked().Addr().As4()
	start := binary.BigEndian.Uint32(base[:])
	out := make([]netip.Prefix, 0, count)
	for i := range count {
		var a [4]byte
		binary.BigEndian.PutUint32(a[:], start+uint32(i)<<(32-bits))
		out = append(out, netip.PrefixFrom(netip.AddrFrom4(a), bits))
	}
	return out, nil
}

// Usable returns how many addresses an AWS subnet of this size can assign:
// AWS reserves the first four and the last address in every subnet.
func Usable(p netip.Prefix) int {
	return 1<<(32-p.Bits()) - 5
}

func main() {
	fmt.Println(Subnets(netip.MustParsePrefix("10.0.0.0/16"), 18, 4))
	fmt.Println(Usable(netip.MustParsePrefix("10.0.0.0/24")))
}
`

const subnetTest = `package main

import (
	"errors"
	"fmt"
	"net/netip"
	"testing"
)

func TestSubnets(t *testing.T) {
	tests := []struct {
		parent string
		bits   int
		count  int
		want   string
	}{
		{"10.0.0.0/16", 18, 4, "[10.0.0.0/18 10.0.64.0/18 10.0.128.0/18 10.0.192.0/18]"},
		{"10.0.0.0/16", 20, 3, "[10.0.0.0/20 10.0.16.0/20 10.0.32.0/20]"},
		{"10.0.0.0/16", 24, 2, "[10.0.0.0/24 10.0.1.0/24]"},
		{"172.16.5.7/24", 26, 4, "[172.16.5.0/26 172.16.5.64/26 172.16.5.128/26 172.16.5.192/26]"},
		{"10.1.0.0/16", 28, 1, "[10.1.0.0/28]"},
	}
	for _, tt := range tests {
		got, err := Subnets(netip.MustParsePrefix(tt.parent), tt.bits, tt.count)
		if err != nil || fmt.Sprint(got) != tt.want {
			t.Errorf("Subnets(%s, %d, %d) = %v, %v; want %s, nil", tt.parent, tt.bits, tt.count, got, err, tt.want)
		}
	}
}

func TestSubnetsErrors(t *testing.T) {
	tests := []struct {
		parent      string
		bits, count int
	}{
		{"10.0.0.0/16", 18, 5},   // only 4 x /18 fit in a /16
		{"10.0.0.0/16", 16, 1},   // child must be smaller than parent
		{"10.0.0.0/16", 8, 1},    // child larger than parent
		{"10.0.0.0/16", 33, 1},   // not a valid IPv4 length
		{"2001:db8::/56", 64, 2}, // IPv6 not supported here
	}
	for _, tt := range tests {
		if _, err := Subnets(netip.MustParsePrefix(tt.parent), tt.bits, tt.count); !errors.Is(err, ErrPlan) {
			t.Errorf("Subnets(%s, %d, %d) error = %v, want one wrapping ErrPlan", tt.parent, tt.bits, tt.count, err)
		}
	}
}

func TestUsable(t *testing.T) {
	for in, want := range map[string]int{"10.0.0.0/24": 251, "10.0.0.0/20": 4091, "10.0.0.0/28": 11, "10.0.0.0/16": 65531} {
		if got := Usable(netip.MustParsePrefix(in)); got != want {
			t.Errorf("Usable(%s) = %d, want %d", in, got, want)
		}
	}
}
`

const sgStarter = `package main

import (
	"fmt"
	"net/netip"
)

// Rule is one inbound security group rule. Protocol is "tcp", "udp" or
// "all" (all protocols and ports; FromPort/ToPort are then ignored).
// The port range is inclusive.
type Rule struct {
	Source   netip.Prefix
	Protocol string
	FromPort uint16
	ToPort   uint16
}

// Allowed reports whether an inbound packet from src with this protocol and
// destination port is permitted. Security groups only contain allow rules:
// a packet is allowed if at least one rule matches, and denied otherwise.
func Allowed(rules []Rule, src netip.Addr, protocol string, port uint16) bool {
	// TODO: return true if any rule matches source, protocol and port.
	for _, r := range rules {
		if r.Source.Contains(src) {
			return true
		}
	}
	return false
}

func main() {
	rules := []Rule{
		{Source: netip.MustParsePrefix("10.0.0.0/20"), Protocol: "tcp", FromPort: 8080, ToPort: 8080},
	}
	fmt.Println(Allowed(rules, netip.MustParseAddr("10.0.3.17"), "tcp", 8080))
	fmt.Println(Allowed(rules, netip.MustParseAddr("10.0.3.17"), "tcp", 22))
}
`

const sgSolution = `package main

import (
	"fmt"
	"net/netip"
)

// Rule is one inbound security group rule. Protocol is "tcp", "udp" or
// "all" (all protocols and ports; FromPort/ToPort are then ignored).
// The port range is inclusive.
type Rule struct {
	Source   netip.Prefix
	Protocol string
	FromPort uint16
	ToPort   uint16
}

// Allowed reports whether an inbound packet from src with this protocol and
// destination port is permitted. Security groups only contain allow rules:
// a packet is allowed if at least one rule matches, and denied otherwise.
func Allowed(rules []Rule, src netip.Addr, protocol string, port uint16) bool {
	for _, r := range rules {
		if !r.Source.Contains(src) {
			continue
		}
		if r.Protocol == "all" {
			return true
		}
		if r.Protocol == protocol && r.FromPort <= port && port <= r.ToPort {
			return true
		}
	}
	return false
}

func main() {
	rules := []Rule{
		{Source: netip.MustParsePrefix("10.0.0.0/20"), Protocol: "tcp", FromPort: 8080, ToPort: 8080},
	}
	fmt.Println(Allowed(rules, netip.MustParseAddr("10.0.3.17"), "tcp", 8080))
	fmt.Println(Allowed(rules, netip.MustParseAddr("10.0.3.17"), "tcp", 22))
}
`

const sgTest = `package main

import (
	"net/netip"
	"testing"
)

var (
	p = netip.MustParsePrefix
	a = netip.MustParseAddr
)

var appSG = []Rule{
	{Source: p("10.0.0.0/20"), Protocol: "tcp", FromPort: 8080, ToPort: 8080},    // load balancer subnet a
	{Source: p("10.0.16.0/20"), Protocol: "tcp", FromPort: 8080, ToPort: 8080},   // load balancer subnet b
	{Source: p("10.0.200.10/32"), Protocol: "tcp", FromPort: 9000, ToPort: 9100}, // metrics scraper
	{Source: p("10.0.250.0/24"), Protocol: "udp", FromPort: 53, ToPort: 53},
	{Source: p("10.0.240.0/24"), Protocol: "all"}, // ops bastion subnet
}

func TestAllowed(t *testing.T) {
	tests := []struct {
		src   string
		proto string
		port  uint16
		want  bool
	}{
		{"10.0.3.17", "tcp", 8080, true},
		{"10.0.17.4", "tcp", 8080, true},
		{"10.0.3.17", "tcp", 22, false},
		{"10.0.3.17", "udp", 8080, false},
		{"10.0.64.9", "tcp", 8080, false},
		{"203.0.113.9", "tcp", 8080, false},
		{"10.0.200.10", "tcp", 9000, true},
		{"10.0.200.10", "tcp", 9100, true},
		{"10.0.200.10", "tcp", 9101, false},
		{"10.0.200.11", "tcp", 9050, false},
		{"10.0.250.3", "udp", 53, true},
		{"10.0.250.3", "tcp", 53, false},
		{"10.0.240.7", "tcp", 22, true},
		{"10.0.240.7", "udp", 5000, true},
	}
	for _, tt := range tests {
		if got := Allowed(appSG, a(tt.src), tt.proto, tt.port); got != tt.want {
			t.Errorf("Allowed(%s, %s, %d) = %v, want %v", tt.src, tt.proto, tt.port, got, tt.want)
		}
	}
	if Allowed(nil, a("10.0.3.17"), "tcp", 8080) {
		t.Error("an empty security group must deny everything")
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-networking',
  moduleId: 'b6-m7-cloud-building-blocks',
  title: 'Cloud networking',
  minutes: 14,
  glossary: ['sd-vpc', 'sd-security-group', 'sd-nat-gateway', 'sd-availability-zone', 'sd-load-balancer'],
  objectives: [
    'Explain regions and availability zones and design a service to survive the loss of one zone',
    'Lay out a VPC with public, private and data subnets per zone, and plan CIDR ranges that do not overlap',
    'Distinguish security groups (stateful, allow-only) from network ACLs (stateless, ordered allow/deny)',
    'Trace inbound traffic through a cloud load balancer and outbound traffic through a NAT gateway or private endpoint',
  ],
  skills: ['cloud', 'networking', 'security'],
  intro: md(
    "When a Go service moves from a laptop to a cloud, the network stops being \"the internet plus localhost\". It becomes something you design: which **region** and **availability zones** the service runs in, which private address ranges it uses, which subnets can reach the internet, and which firewall rules let the load balancer, and only the load balancer, talk to your instances.",
    "Get this wrong and the symptoms are confusing: timeouts instead of errors (a packet silently dropped by a rule), an outage when one zone fails (everything was in one subnet), a surprise bill (all traffic to object storage going through a NAT gateway), or two networks that can never be connected (overlapping CIDR ranges). This lesson covers the building blocks; the names are AWS's, and other clouds have direct equivalents.",
  ),
  analogy: md(
    "A **region** is a city; **availability zones** are separate districts with their own power stations, close enough for a fast commute. Your **VPC** is a private gated estate in that city with its own street numbering (the CIDR range). **Subnets** are streets, each in one district. A **public subnet** has a gate to the main road (an internet gateway route); a **private subnet** has only a courier office (the NAT gateway) that can send parcels out and receive the replies, but nobody outside can walk in. **Security groups** are the doormen at each house, with a guest list and a memory of who left so they can let them back in; **network ACLs** are the barrier at the end of each street, checking every car in both directions against a numbered list, with no memory.",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'url-to-page' } },
    caption: md(
      "Simulation (model). A request's journey: DNS, TCP and TLS to the load balancer, then the Go server and the database, with a latency budget. In a cloud deployment each hop crosses pieces this lesson names: the load balancer sits in public subnets, the Go instances and the database in private subnets, and security groups decide at every hop whether the packet is allowed at all.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'cloud', props: { scenario: 'container-networking' } },
      caption: md(
        "Simulation (model). The same ideas at the scale of one host: private addresses on a bridge, NAT to reach the outside world, and explicit port publishing for inbound traffic. A VPC applies them to a whole data centre: private ranges, a NAT gateway for outbound traffic, and a load balancer as the published entry point.",
      ),
    },
  ],
  internals: md(
    "### Regions and availability zones",
    "A **region** is a geographic area; each region contains several **availability zones** (AZs), each one or more data centres with independent power, cooling and networking, connected to the others by low-latency links (AWS regions and zones docs). Zones fail independently, so the basic availability pattern is: **run at least two of everything, in different zones**. Latency between zones is low but not zero, and cross-zone traffic is often billed; latency between regions is tens to hundreds of milliseconds, which is why synchronous replication stays inside a region.",
    "### VPCs, subnets and route tables",
    "A **VPC** is a private network with an IPv4 range you choose from private space (RFC 1918, e.g. `10.0.0.0/16`). In AWS a VPC spans a region and each **subnet** lives in exactly one zone; in Google Cloud a VPC is global and subnets are regional, a real design difference between providers. Each subnet is associated with a **route table**:",
    "- **Public subnet**: has a route `0.0.0.0/0 → internet gateway`. Resources with a public IP are reachable from the internet (if the firewall allows). Put load balancers and NAT gateways here, not application instances.\n- **Private subnet**: the default route goes to a **NAT gateway** in a public subnet. Instances can open outbound connections (to pull images or call a payment API) and receive the replies, but nothing on the internet can initiate a connection to them. A NAT gateway is a zonal resource, so use one per zone for resilience (VPC NAT gateway docs).\n- **Isolated/data subnet**: no internet route at all. Databases live here.",
    "AWS reserves five addresses in every subnet (the first four and the last; subnet sizing docs), and IPv4 subnets must be between /16 and /28. Plan generously: a Kubernetes cluster that gives each pod a VPC address can exhaust a /24 quickly.",
    "### Firewalls: security groups and network ACLs",
    "- **Security groups** attach to network interfaces (instances, load balancers, databases). Rules are **allow-only**; anything not allowed is denied. They are **stateful**: if an inbound connection is allowed, its return traffic is allowed automatically, and vice versa. A rule's source can be a CIDR or **another security group**, which is how you say \"only the load balancer may reach port 8080\" without hard-coding addresses (VPC security groups docs).\n- **Network ACLs** attach to subnets, are **stateless** (return traffic needs its own rule, including ephemeral ports) and evaluate **numbered allow and deny rules in order**, first match wins (network ACL docs). Most teams leave NACLs at the default and do access control with security groups.",
    "### Load balancers and private access to services",
    "A cloud load balancer is a managed, multi-zone fleet: you enable it in a public subnet per zone, it health-checks targets in private subnets and spreads traffic across zones. Layer-7 (HTTP) balancers route by host and path and terminate TLS; layer-4 balancers forward TCP/UDP. Traffic from private subnets to provider services such as object storage can bypass the NAT gateway through a **VPC endpoint** (for S3 and DynamoDB, a gateway endpoint is a route-table entry; gateway endpoints docs), which is both cheaper and keeps the traffic off the internet path.",
  ),
  deepDive: md(
    "### The same layout as code",
    "Networks are almost always created with infrastructure as code. A fragment in Terraform (AWS provider), showing a zonal subnet and a security-group-to-security-group rule:",
    fence(`resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags       = { Name = "main" }
}

resource "aws_subnet" "app_a" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.32.0/20"
  availability_zone = "eu-west-1a"
}

resource "aws_security_group" "lb" {
  name   = "lb"
  vpc_id = aws_vpc.main.id
}

resource "aws_security_group" "app" {
  name   = "app"
  vpc_id = aws_vpc.main.id
}

# Only the load balancer's security group may reach the app on 8080.
resource "aws_vpc_security_group_ingress_rule" "app_from_lb" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.lb.id
  ip_protocol                  = "tcp"
  from_port                    = 8080
  to_port                      = 8080
}`, 'hcl'),
    "### Connecting networks",
    "VPC peering, transit gateways and VPNs connect VPCs to each other and to offices. All of them route by destination address, so **overlapping CIDR ranges cannot be connected** without NAT tricks. Allocate non-overlapping ranges per environment and region from a central plan (an IP address management spreadsheet or tool) before the first VPC exists; renumbering a live network is one of the most expensive migrations there is.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A two-zone VPC for a Go service',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 70, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN', x: 200, y: 300, config: { location: 'edge, outside the VPC' } },
            { id: 'lb', kind: 'load-balancer', label: 'HTTP load balancer', x: 360, y: 300, config: { subnets: 'public-a, public-b', sg: 'lb: 443 from 0.0.0.0/0' } },
            { id: 'api', kind: 'go-service', label: 'api', x: 560, y: 300, replicas: 4, config: { subnets: 'app-a, app-b (private)', sg: 'app: 8080 from sg lb only', zones: '2 per zone' } },
            { id: 'db', kind: 'postgres', label: 'Managed PostgreSQL', x: 800, y: 430, replicas: 2, config: { subnets: 'data-a, data-b (no internet route)', primary: 'zone a', standby: 'zone b', sg: 'db: 5432 from sg app only' } },
            { id: 's3', kind: 'object-storage', label: 'Object storage', x: 800, y: 170, config: { access: 'gateway VPC endpoint (no NAT)' } },
            { id: 'pay', kind: 'external-api', label: 'Payment provider', x: 560, y: 520, config: { path: 'NAT gateway per zone → internet' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'e2', from: 'cdn', to: 'lb', protocol: 'https' },
            { id: 'e3', from: 'lb', to: 'api', protocol: 'http', label: ':8080, cross-zone' },
            { id: 'e4', from: 'api', to: 'db', protocol: 'sql', label: ':5432' },
            { id: 'e5', from: 'api', to: 's3', protocol: 's3', label: 'via VPC endpoint' },
            { id: 'e6', from: 'api', to: 'pay', protocol: 'https', label: 'outbound via NAT' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Checkout request',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'Only the load balancer has a public address.' },
                { edge: 'e3', note: 'The app security group admits port 8080 from the lb security group only.' },
                { edge: 'e4', note: 'The database sits in subnets with no route to the internet at all.' },
                { edge: 'e4', reverse: true },
                { edge: 'e6', note: 'Outbound call leaves through the NAT gateway in the same zone; replies come back, nobody can connect in.' },
                { edge: 'e6', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Three tiers of subnets, each repeated in two zones: public (load balancer, NAT gateways), private app subnets for the Go replicas, and data subnets with no internet route. Security groups chain the tiers by reference (lb → app → db). Losing zone a removes half the replicas and the database primary; the load balancer routes to zone b and the managed database fails over to its standby there.",
    ),
  },
  tradeoffs: md(
    "### How many zones, how many regions",
    "- **Single zone**: cheapest and lowest latency between components; one zone failure is a full outage. Acceptable for dev and batch work.\n- **Multi-zone in one region** (the usual production default): survives a zone failure with synchronous database replication; costs duplicated capacity, per-zone NAT gateways and cross-zone data transfer.\n- **Multi-region**: survives a region failure and serves distant users faster; costs asynchronous replication (and therefore possible data loss on failover or a conflict-resolution design), much more operational complexity, and often double the bill. Choose it from an explicit recovery objective, not by default.",
    "### Security groups vs network ACLs vs a service mesh",
    "Security groups are precise (per interface, reference-based) and stateful, so they are the main tool. NACLs are a coarse, stateless subnet-wide backstop, useful for blanket denies (block a known bad range) but easy to break with forgotten ephemeral-port rules. Identity-based controls (mTLS in a mesh, IAM-authenticated database connections) add a layer that does not depend on IP addresses at all, at the cost of more moving parts. Layer them; none replaces authentication in the application.",
    "### NAT gateway vs endpoints vs public IPs",
    "A NAT gateway is simple and keeps instances private, but it is billed per hour and per GB processed and is zonal. VPC endpoints remove that cost and path for supported provider services. Giving instances public IPs avoids NAT entirely but exposes every instance to the internet and makes the security group the only barrier.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `public-a  10.0.0.0/20    4091 usable
public-b  10.0.16.0/20   4091 usable
app-a     10.0.32.0/20   4091 usable
app-b     10.0.48.0/20   4091 usable
data-a    10.0.64.0/20   4091 usable
data-b    10.0.80.0/20   4091 usable
lb  -> app:8080 allow (from public subnets)
lb  -> app:22   deny (no rule)
db  -> app:8080 deny (no rule)
net -> app:8080 deny (no rule)`,
  },
  walkthrough: [
    { lines: [9, 16], text: "`net/netip` has no \"split this prefix\" helper, so we do the arithmetic: an IPv4 address is a 32-bit number, and the i-th child of length `bits` starts `i × 2^(32-bits)` addresses after the parent's base. `Masked()` guards against a parent written with host bits set." },
    { lines: [18, 20], text: "A /20 has 4,096 addresses; AWS reserves five per subnet (network address, VPC router, DNS, one for future use, broadcast), leaving 4,091." },
    { lines: [22, 36], text: "A minimal security group: a list of **allow** rules. If no rule matches, the packet is dropped. Real rules also have a protocol and a port range (exercise 2), and can name another security group as the source." },
    { lines: [38, 46], text: "Carve six /20s from the /16: public, app and data tiers, one subnet per tier per zone. Most of the /16 (10.0.96.0 upwards) stays free for later tiers or another cluster: plan for growth." },
    { lines: [48, 51], text: "The app security group admits port 8080 only from the public subnets, where the load balancer lives. Referencing the load balancer's security group instead of CIDRs is tighter still (see the Terraform fragment)." },
    { lines: [52, 58], text: "The load balancer reaches 8080 but not SSH on 22. The database tier and the internet are denied. A denied packet is **dropped**, not rejected: the client sees a timeout, not `connection refused`, which is the classic signature of a firewall problem." },
  ],
  failureExperiment: {
    spec: { kind: 'net', props: { scenario: 'url-to-page' } },
    instructions: md(
      "**In the Go example (real execution):**",
      "1. Change the subnet length on line 43 from `20` to `24`. Every subnet now holds 251 usable addresses. Imagine a Kubernetes cluster that assigns each pod a VPC IP: at a few dozen pods per node, how many nodes fit in `app-a`? Address exhaustion shows up as pods stuck in `ContainerCreating`, not as a clear error.\n2. Add a rule `{\"ssh from anywhere\", netip.MustParsePrefix(\"0.0.0.0/0\"), 22}` to `appSG` and run: every address on the internet can now try to log in. That single line is one of the most common findings in cloud security reviews.\n3. Thought experiment: suppose `app-b` had been created in zone a by mistake (a subnet's zone is set when it is created, not by its name). Which parts of the architecture above would still survive a zone-a failure?",
      "**In the simulation:** step through the URL-to-page journey and mark which hop would time out if the app security group did not allow the load balancer, and which would fail if the NAT gateway in zone a were down for an instance in zone a.",
    ),
  },
  production: md(
    "- **Zones**: spread replicas evenly across at least two zones (Kubernetes topology spread constraints or autoscaling groups over several subnets) and keep enough capacity to absorb a lost zone.\n- **Least privilege by reference**: security group rules that name other security groups, never `0.0.0.0/0` except on the public load balancer's HTTPS port. No SSH from the internet; use a managed session service or a bastion with short-lived credentials.\n- **Cost traps**: NAT gateway data processing (route object storage through endpoints), cross-zone traffic (keep chatty components zone-local where possible), and idle public IPv4 addresses where your provider charges for them.\n- **Observability**: enable VPC flow logs to see accepted and rejected flows; a timeout with no application log is usually a dropped packet.\n- **DNS**: services should talk to each other by name (managed private DNS zones, Kubernetes Services), never by hard-coded private IPs that change on every replacement.\n- **IP planning**: allocate non-overlapping CIDRs per environment and region up front, and leave room for growth.",
  ),
  mistakes: [
    {
      title: 'Opening a port to the world to "make it work"',
      wrong: `resource "aws_vpc_security_group_ingress_rule" "db_debug" {
  security_group_id = aws_security_group.db.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 5432
  to_port           = 5432
}`,
      right: `resource "aws_vpc_security_group_ingress_rule" "db_from_app" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}`,
      explanation: "A timeout during setup tempts people to allow `0.0.0.0/0` \"temporarily\". If the database also has a public address, it is now exposed to scanning and credential stuffing. Allow the specific source security group, and keep databases in subnets without an internet route so a rule mistake alone cannot expose them.",
    },
    {
      title: 'Everything in one zone',
      explanation: "Two replicas behind a load balancer look redundant, but if both are in subnets in the same zone (or the database has no standby elsewhere), a single zone failure is a full outage. Check where things actually run: subnets per zone for the load balancer, instance spread across zones, and a database standby in another zone.",
    },
    {
      title: 'Overlapping CIDR ranges',
      explanation: "Creating every VPC as `10.0.0.0/16` is convenient until staging must peer with production, or the office VPN must reach both: routes cannot distinguish overlapping ranges, so the networks cannot be connected without renumbering. Allocate distinct ranges per environment and region from the start.",
    },
    {
      title: 'Forgetting return traffic in a network ACL',
      explanation: "NACLs are stateless. Allowing inbound TCP 443 is not enough: the responses leave on the client's ephemeral port, so an outbound rule for the ephemeral port range is needed too. Symptoms are intermittent hangs that disappear when the NACL is reset to the default. Prefer stateful security groups for fine-grained control.",
    },
  ],
  bestPractices: [
    "Run every tier in at least two availability zones, with one subnet per tier per zone.",
    "Keep application instances and databases in private subnets; expose only the load balancer.",
    "Write security group rules that reference other security groups, and treat `0.0.0.0/0` on anything but the public HTTPS listener as a defect.",
    "Use one NAT gateway per zone for outbound traffic, and VPC endpoints for provider services such as object storage.",
    "Plan non-overlapping CIDR ranges for every environment and region before creating the first VPC, and manage networks as code.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "An instance in a private subnet can call an external API, but a request from the internet to the same instance times out. Why?",
      options: [
        'The NAT gateway is broken',
        'The private subnet routes outbound traffic through a NAT gateway, which allows replies but not connections initiated from outside',
        'Security groups block all outbound traffic by default',
        'Private subnets cannot use TCP',
      ],
      answer: 1,
      explanation: "That is exactly what a private subnet is for: outbound connections through NAT, with their replies, work; nothing outside can initiate a connection. Inbound traffic should arrive through a load balancer in a public subnet.",
    },
    {
      kind: 'mcq',
      prompt: "A security group allows inbound TCP 443 from anywhere and has no outbound rules except the default. A network ACL on the subnet allows inbound 443 and has no outbound allow rules. What happens to HTTPS requests?",
      options: [
        'They succeed: both are stateful',
        'They fail: the security group is stateless',
        'They fail: the NACL is stateless and blocks the responses on ephemeral ports',
        'They succeed: NACLs only apply to outbound traffic',
      ],
      answer: 2,
      explanation: "Security groups track connections, so the response is allowed automatically. Network ACLs do not: the response packets need an explicit outbound rule for the ephemeral port range, otherwise they are dropped.",
    },
    {
      kind: 'predict',
      prompt: "Planning VPC peering. What does this print?",
      code: `package main

import (
	"fmt"
	"net/netip"
)

func main() {
	vpc := netip.MustParsePrefix("10.0.0.0/16")
	peer := netip.MustParsePrefix("10.0.128.0/17")
	office := netip.MustParsePrefix("192.168.0.0/16")
	fmt.Println(vpc.Overlaps(peer), vpc.Overlaps(office))
	fmt.Println(vpc.Contains(netip.MustParseAddr("10.0.255.255")))
}`,
      answer: `true false
true`,
      explanation: "`10.0.128.0/17` is the upper half of `10.0.0.0/16`, so they overlap and cannot be peered with plain routing. `192.168.0.0/16` does not overlap. `10.0.255.255` is the last address of the /16, so `Contains` is true.",
    },
    {
      kind: 'findbug',
      prompt: "The service went down for an hour during an availability-zone outage even though it runs two replicas. Which line explains it?",
      code: `resource "aws_instance" "api" {
  count                  = 2
  ami                    = var.api_ami
  instance_type          = "t3.small"
  subnet_id              = aws_subnet.app_a.id
  vpc_security_group_ids = [aws_security_group.app.id]
}`,
      bugLines: [5],
      explanation: "Both instances are placed in `app_a`, a single subnet and therefore a single zone. Spread them across subnets in different zones (for example `subnet_id = [aws_subnet.app_a.id, aws_subnet.app_b.id][count.index]`, or better an autoscaling group over both subnets).",
    },
  ],
  exercises: [
    {
      id: 'b6-cloud-networking-ex1',
      title: 'Plan subnets with net/netip',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Subnets(parent, bits, count)`, returning `count` consecutive child prefixes of length `bits` starting at the parent's first address, and `Usable(p)`, the number of assignable addresses in an AWS subnet (size minus the five reserved addresses).",
        "Return an error wrapping `ErrPlan` when the parent is not IPv4, when `bits` is not longer than the parent prefix or exceeds 32, or when `count` children do not fit.",
      ),
      starter: subnetStarter,
      solution: subnetSolution,
      hints: [
        "`parent.Masked().Addr().As4()` gives a `[4]byte`; `binary.BigEndian.Uint32` turns it into a number.",
        "Each child is `1 << (32-bits)` addresses long; at most `1 << (bits-parent.Bits())` fit.",
        "Build each child with `binary.BigEndian.PutUint32`, `netip.AddrFrom4` and `netip.PrefixFrom`.",
      ],
      check: { type: 'test', testCode: subnetTest },
      expectedOutputDescription: "`go test` passes `TestSubnets`, `TestSubnetsErrors` and `TestUsable`.",
    },
    {
      id: 'b6-cloud-networking-ex2',
      title: 'Evaluate security group rules',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "The starter `Allowed` lets in any packet whose source matches a rule, ignoring protocol and ports. That is how a rule for the metrics scraper on 9000-9100 accidentally opens SSH. Fix it so a rule matches only if the source is in its prefix **and** either its protocol is `all`, or the protocol matches and the port is within the inclusive range.",
        "Remember the security group model: allow rules only, any match permits, no match denies.",
      ),
      starter: sgStarter,
      solution: sgSolution,
      hints: [
        "Check `r.Source.Contains(src)` first and `continue` if it does not match.",
        "`all` matches every protocol and port.",
        "Otherwise require `r.Protocol == protocol && r.FromPort <= port && port <= r.ToPort`.",
      ],
      check: { type: 'test', testCode: sgTest },
      expectedOutputDescription: "`go test` passes `TestAllowed`.",
    },
  ],
  realWorld: md(
    "- **Zone design**: AWS documents regions as containing multiple isolated availability zones and recommends deploying across zones for high availability; its fault isolation whitepaper explains how zonal and regional services fail differently. Google Cloud and Azure use the same region/zone model with different scoping of networks.\n- **Subnet arithmetic**: the AWS subnet sizing page lists the five reserved addresses and the /16 to /28 size limits used in the exercise.\n- **Firewalls**: AWS documents security groups as stateful allow-lists that can reference other groups, and network ACLs as stateless, ordered rule lists; Azure network security groups and Google Cloud firewall rules offer similar stateful filtering.\n- **NAT and endpoints**: the NAT gateway docs recommend a gateway per zone, and gateway endpoints for S3 and DynamoDB route that traffic privately without NAT.",
  ),
  goConnection: {
    lessons: ['l5-net-http-server-config', 'l5-configuration', 'l7-security-web', 'l4-timeouts'],
    note: md(
      "`net/netip` (immutable, comparable `Addr` and `Prefix` values) is the modern Go package for this kind of address arithmetic, used here for planning and rule checks. In services, the networking lessons matter in two places: bind the server to `:8080` inside a private subnet and let the load balancer face the internet, and always set client and server timeouts, because a dropped packet from a firewall rule shows up as a hang, not an error.",
    ),
  },
  summary: [
    'Regions contain independent availability zones; production services run every tier in at least two zones.',
    'A VPC has a private CIDR range split into zonal subnets: public (load balancers, NAT), private (apps) and data (no internet route).',
    'Security groups are stateful allow-lists that can reference each other; network ACLs are stateless, ordered allow/deny lists per subnet.',
    'Private instances reach the internet through a NAT gateway per zone and provider services through VPC endpoints.',
    'Plan non-overlapping address ranges early; a dropped packet looks like a timeout.',
  ],
  furtherReading: [
    { title: 'Amazon EC2: regions and availability zones', url: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html', kind: 'official' },
    { title: 'Amazon VPC: subnet CIDR blocks (sizing, reserved addresses)', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html', kind: 'official' },
    { title: 'Amazon VPC: security groups', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html', kind: 'official' },
    { title: 'Amazon VPC: network ACLs', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html', kind: 'official' },
    { title: 'Amazon VPC: NAT gateways', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html', kind: 'official' },
    { title: 'Gateway endpoints (S3, DynamoDB)', url: 'https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html', kind: 'official' },
    { title: 'AWS Fault Isolation Boundaries (whitepaper)', url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/abstract-and-introduction.html', kind: 'official' },
    { title: 'net/netip package', url: 'https://pkg.go.dev/net/netip', kind: 'package' },
  ],
  thinking: {
    model:
      'A cloud network is a floor plan you draw yourself: address ranges are rooms, subnets decide which rooms have doors to the street, and security groups are the locks on each door. Draw it so that every tier survives losing a zone and only the lobby faces the internet.',
    questions: [
      'Which components must be reachable from the internet, and can it be only the load balancer?',
      'Does every tier run in at least two zones?',
      'Do our address ranges overlap with any network we might peer or connect to later?',
      'How do private instances reach the internet and provider APIs?',
      'If a packet is dropped, which rule dropped it: security group, network ACL, or route table?',
    ],
    approach: [
      'Pick a non-overlapping CIDR for the VPC with room to grow, and plan peering and on-premise ranges now.',
      'Create public, private and data subnets in each zone; only load balancers and NAT go in public.',
      'Write security groups that reference each other (app allows from load balancer, database allows from app).',
      'Give each zone its own NAT gateway and use VPC endpoints for provider services.',
      'When debugging a timeout, check routes, security groups and network ACLs in order, including return traffic.',
    ],
    rulesOfThumb: [
      'Never open 0.0.0.0/0 to a database or admin port to make something work.',
      'Security groups are stateful; network ACLs are not, so ACLs need rules for return traffic.',
      'A dropped packet looks like a timeout, not an error.',
      'Overlapping CIDRs are nearly impossible to fix later; plan addresses early.',
    ],
    misconceptions: [
      {
        myth: 'A private subnet means instances have no internet access at all.',
        reality: 'They have no inbound path; outbound still works through a NAT gateway if routed.',
      },
      {
        myth: 'One availability zone is fine because the cloud is reliable.',
        reality: 'Zones do fail; production tiers need at least two.',
      },
    ],
    models: ['blast-radius', 'think-like-an-attacker', 'boundaries-and-contracts'],
  },
}
