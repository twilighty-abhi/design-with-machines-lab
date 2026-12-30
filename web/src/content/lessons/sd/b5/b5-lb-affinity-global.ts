import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-lb-affinity-global',
  moduleId: 'b5-m1-load-balancing',
  title: 'Session affinity and global load balancing',
  minutes: 14,
  objectives: [
    'Explain how sticky sessions work (cookie, source IP, consistent hash) and what they cost in balance and failure handling',
    'Measure how many users lose their session when a replica dies under modulo hashing versus rendezvous hashing',
    'Compare DNS-based geo routing and anycast for spreading users across regions',
    'Design region failover and spillover so one region going down or getting hot does not take users with it',
  ],
  skills: ['scalability', 'networking', 'system-design'],
  intro: md(
    "The previous lesson assumed any replica can serve any request. Two situations break that assumption. First, **session affinity**: a replica holds something about the user in memory (a login session, a WebSocket, a warm per-user cache), so the balancer should keep sending that user to the same replica. Second, **global load balancing**: once a service runs in several regions, the first routing decision is not *which replica* but *which region*, and it usually happens before the request ever reaches a load balancer, in DNS or in the network itself.",
    "Both are about sending traffic somewhere *specific* instead of somewhere *idle*, and both have a price: less even load, and more users affected when the chosen place fails.",
  ),
  analogy: md(
    "Affinity is having a regular barber. It is convenient (they remember your haircut), but on a day your barber is booked solid you wait while other chairs are empty, and if they quit you start from scratch with someone new.",
    "Global load balancing is a chain of shops in several cities. The phone directory (DNS) lists the shop nearest to your address; a single national phone number that rings in the closest branch is anycast. If one city's shop floods, the directory has to start sending people to the next city over.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'load-balancing' } },
    caption: md(
      "Use the balancer simulation to see why affinity costs balance: pinning a user (or a hash key) to one backend means that backend's share is fixed by which users it owns, not by how busy it is. Compare a load-aware strategy with the effectively fixed assignment that stickiness gives you. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  internals: md(
    "### Ways to be sticky",
    "- **Balancer-issued cookie.** On the first response the L7 balancer sets a cookie naming the chosen backend; later requests carrying it go back there. Survives client IP changes; needs L7 (and TLS terminated at the balancer).\n- **Application cookie.** The balancer hashes an app cookie such as a session id. Same idea, the app controls the key.\n- **Source IP hash.** Works at L4 with no cookies, but many users behind one NAT or corporate proxy share an IP and pile onto one backend, and mobile users change IP mid-session.\n- **Key hashing.** Route by user id, room id or tenant id with **consistent** or **rendezvous hashing**, so the same key always lands on the same backend and removing a backend only moves the keys it owned.",
    "### What affinity costs",
    "- **Uneven load.** A backend's load is the sum of its pinned users, and a few heavy users (or one NAT'd office) can make it the hot spot while others idle.\n- **Failure loses state.** When the pinned backend dies or is drained, the user's in-memory state goes with it. With naive `hash % N` affinity, changing N remaps almost every user, so one crash logs out far more people than were on the dead replica.\n- **Slower scale-out.** New replicas receive only new users; existing ones stay pinned, so adding capacity takes effect slowly.",
    "The usual answer is to make affinity an **optimization, not a requirement**: keep the authoritative session in Redis, the database or a signed token, and use stickiness only to improve cache hit rates. Long-lived connections such as WebSockets are the exception where some affinity is inherent, because the connection itself lives on one server.",
    "### Global load balancing",
    "- **DNS-based (GeoDNS / latency-based).** The authoritative DNS server answers with the address of the region it judges best for the resolver asking: by geography, measured latency, weights or health. Resolvers may send the client's subnet ([EDNS Client Subnet, RFC 7871](https://www.rfc-editor.org/rfc/rfc7871)) so the decision is based on the user, not the resolver. Limits: answers are cached for the TTL (and some clients ignore short TTLs), so failover takes at least a TTL.\n- **Anycast.** The same IP address is announced via BGP from many locations; the internet's routing delivers each packet to a topologically nearby one ([RFC 4786](https://www.rfc-editor.org/rfc/rfc4786) describes operating anycast services). Failover is a routing change rather than a DNS change, and no client caching is involved. Used by CDNs, public DNS resolvers and global cloud load balancers, which then proxy to a backend region.\n- **Health and spillover.** Either way, the global layer needs per-region health and capacity: send users to the nearest region *unless* it is down or too busy, then spill to the next nearest.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Two regions behind latency-based DNS, sessions outside the replicas',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Users (EU and US)', x: 80, y: 300 },
            { id: 'dns', kind: 'dns', label: 'GeoDNS: api.example.com', x: 260, y: 90, config: { policy: 'latency + health', ttl: '60s' } },
            { id: 'lb-eu', kind: 'load-balancer', label: 'eu-west LB', x: 380, y: 210, replicas: 2, config: { affinity: 'cookie, optional' } },
            { id: 'lb-us', kind: 'load-balancer', label: 'us-east LB', x: 380, y: 430, replicas: 2 },
            { id: 'app-eu', kind: 'go-service', label: 'api eu-west', x: 610, y: 210, replicas: 3 },
            { id: 'app-us', kind: 'go-service', label: 'api us-east', x: 610, y: 430, replicas: 3 },
            { id: 'redis-eu', kind: 'redis', label: 'sessions eu', x: 850, y: 210 },
            { id: 'redis-us', kind: 'redis', label: 'sessions us', x: 850, y: 430 },
          ],
          edges: [
            { id: 'u-dns', from: 'user', to: 'dns', protocol: 'udp', label: 'which region?' },
            { id: 'u-eu', from: 'user', to: 'lb-eu', protocol: 'https' },
            { id: 'u-us', from: 'user', to: 'lb-us', protocol: 'https' },
            { id: 'lbeu-app', from: 'lb-eu', to: 'app-eu', protocol: 'http' },
            { id: 'lbus-app', from: 'lb-us', to: 'app-us', protocol: 'http' },
            { id: 'appeu-r', from: 'app-eu', to: 'redis-eu', protocol: 'redis' },
            { id: 'appus-r', from: 'app-us', to: 'redis-us', protocol: 'redis' },
            { id: 'r-repl', from: 'redis-eu', to: 'redis-us', protocol: 'tcp', async: true, label: 'cross-region replication (optional)' },
          ],
          flows: [
            {
              id: 'eu-user', name: 'EU user, normal day', steps: [
                { edge: 'u-dns', note: 'DNS answers with the eu-west address (lowest latency, healthy)' },
                { edge: 'u-dns', reverse: true },
                { edge: 'u-eu' },
                { edge: 'lbeu-app', note: 'any replica can serve: the session is in Redis' },
                { edge: 'appeu-r' },
                { edge: 'appeu-r', reverse: true },
                { edge: 'lbeu-app', reverse: true },
                { edge: 'u-eu', reverse: true },
              ],
            },
            {
              id: 'failover', name: 'eu-west fails', steps: [
                { edge: 'u-dns', note: 'health check failed: DNS now answers with us-east (after cached answers expire)' },
                { edge: 'u-dns', reverse: true },
                { edge: 'u-us', note: 'higher latency, and the session must exist in us-east or the user logs in again' },
                { edge: 'lbus-app' },
                { edge: 'appus-r' },
                { edge: 'appus-r', reverse: true },
                { edge: 'lbus-app', reverse: true },
                { edge: 'u-us', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Region choice happens in DNS; replica choice happens at each region's balancer. Because sessions live in a store rather than in replica memory, cookie affinity inside a region is optional. Step through the failover flow: DNS failover is bounded below by the TTL, and whether users stay logged in depends on whether session data is available in the surviving region.",
    ),
  },
  tradeoffs: md(
    "- **No affinity (stateless replicas)**: best balance, trivial failover and scale-out. Costs a shared session store and a network hop per request.\n- **Cookie affinity**: choose when replicas hold valuable local state such as warm per-user caches or in-progress uploads. Costs uneven load and state lost on failure, and needs L7.\n- **Source-IP affinity**: works at L4 without cookies. Breaks with NAT (many users on one backend) and with clients that change IP.\n- **Consistent or rendezvous hashing on a key**: choose for sharded in-memory state (chat rooms, per-tenant caches). Minimal reshuffling on membership change. Costs: hot keys still make hot backends; needs a stable membership view.\n- **GeoDNS / latency-based DNS**: cheap and works with any backend. Failover is slow (TTL plus clients that cache longer) and routing is per resolver, not per user, without ECS.\n- **Anycast**: fast, cache-free failover and naturally nearby routing. Needs your own address space and BGP (or a provider that offers it); routing follows network topology, which is not always the lowest-latency path, and long TCP flows can break if routes change mid-connection.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
)

func hash(s string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(s))
	x := h.Sum64()
	// FNV alone mixes similar strings poorly; finish with a 64-bit mixer
	// (the splitmix64 finalizer) so every bit of the input affects the result.
	x ^= x >> 30
	x *= 0xbf58476d1ce4e5b9
	x ^= x >> 27
	x *= 0x94d049bb133111eb
	x ^= x >> 31
	return x
}

// Modulo: user -> replicas[hash(user) % len(replicas)].
func modulo(user string, replicas []string) string {
	return replicas[hash(user)%uint64(len(replicas))]
}

// Rendezvous (highest random weight): score every replica for this user,
// pick the highest. Removing a replica only moves the users it owned.
func rendezvous(user string, replicas []string) string {
	best, bestScore := "", uint64(0)
	for _, r := range replicas {
		if s := hash(r + "/" + user); best == "" || s > bestScore {
			best, bestScore = r, s
		}
	}
	return best
}

func main() {
	before := []string{"app-1", "app-2", "app-3", "app-4"}
	after := []string{"app-1", "app-3", "app-4"} // app-2 crashed
	const users = 10000

	for _, s := range []struct {
		name string
		pick func(string, []string) string
	}{{"modulo", modulo}, {"rendezvous", rendezvous}} {
		load := map[string]int{}
		moved, orphaned := 0, 0
		for i := range users {
			u := fmt.Sprintf("user-%d", i)
			was, now := s.pick(u, before), s.pick(u, after)
			load[was]++
			if was != now {
				moved++
				if was == "app-2" {
					orphaned++
				}
			}
		}
		fmt.Printf("%-10s load=%v\\n", s.name, []int{load["app-1"], load["app-2"], load["app-3"], load["app-4"]})
		fmt.Printf("%-10s sessions lost when app-2 dies: %d (owned by app-2: %d, collateral: %d)\\n",
			s.name, moved, orphaned, moved-orphaned)
	}
}`,
    expectedOutput: `modulo     load=[2554 2396 2561 2489]
modulo     sessions lost when app-2 dies: 7418 (owned by app-2: 2396, collateral: 5022)
rendezvous load=[2517 2508 2430 2545]
rendezvous sessions lost when app-2 dies: 2508 (owned by app-2: 2508, collateral: 0)`,
  },
  walkthrough: [
    { lines: [8, 20], text: "A 64-bit hash: FNV-1a from the standard library, followed by a bit mixer. Without the mixer, strings that differ only in their last characters (`app-1/user-7`, `app-2/user-7`) produce scores that are too similar and rendezvous hashing becomes visibly uneven." },
    { lines: [22, 25], text: "**Modulo affinity**: `hash(user) % N`. Simple and perfectly even, but the result depends on N." },
    { lines: [27, 37], text: "**Rendezvous (highest random weight) hashing**: score each replica together with the user and pick the highest score. A user's choice only changes if the replica they were on disappears, because every other replica's score for them is unchanged." },
    { lines: [39, 65], text: "10,000 users are assigned with four replicas, then app-2 crashes. Both schemes spread load evenly. But modulo moves about 74% of all users, two thirds of them **collateral**: users whose replica is still healthy. Rendezvous moves exactly the ~25% who were on app-2. If sessions live in replica memory, that difference is the number of people logged out by one crash." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the simulator, start with 4 servers at a load they handle comfortably, then drop to 3. Latency rises on the survivors because their share grows by a third. With sticky sessions the remaining replicas also absorb the dead one's users unevenly, depending on how those users rehash.\n2. In the Go example, change `after` to add a replica (`app-5`) instead of removing one. Predict how many users each scheme moves, then run. Modulo moves about 80% of users; rendezvous moves only the ~20% that the new replica now wins, which is exactly the share it should take.\n3. Give one user 1000 times the traffic of the others (a big customer behind one NAT). With any form of affinity, whichever replica owns that key is now the hot spot no matter how even the user counts are. What would you change: split the key, or drop affinity for that tenant?",
    ),
  },
  production: md(
    "- **Keep sessions out of replica memory** where possible, so affinity only affects cache warmth. If you must keep them in memory, drain replicas slowly on deploy (stop new sessions, wait for existing ones to end or time out).\n- **Bound stickiness**: give affinity cookies a lifetime so users rebalance after scale-out, and let the balancer break affinity when the pinned backend is unhealthy rather than failing the request.\n- **WebSockets and long-lived streams**: stickiness is inherent. Plan reconnection (clients reconnect with backoff and jitter to any replica) and cap connection lifetime so load evens out.\n- **DNS TTLs**: short TTLs (tens of seconds) speed up failover but raise query volume, and some clients and resolvers cache longer than asked. Test real failover time, do not assume it equals the TTL.\n- **Region capacity**: each region must have the headroom to absorb a failed region's traffic, or failover simply moves the outage. Watch per-region utilization and spill before a region saturates.\n- **Data follows users**: routing a user to another region only helps if their data (or at least a read-only copy) is there. Global routing and multi-region data replication have to be designed together.",
  ),
  mistakes: [
    {
      title: 'hash(user) % N affinity with in-memory sessions',
      explanation: "Changing N, by a crash, a deploy or autoscaling, remaps most users, not just those on the replica that changed. The example shows one crash out of four logging out about three quarters of all users. Use consistent or rendezvous hashing, and better, move the session out of process memory.",
    },
    {
      title: 'Source-IP stickiness behind NAT',
      explanation: "A whole office, a mobile carrier gateway or a corporate proxy can appear as one IP. Every one of those users lands on one backend. Prefer cookie-based affinity at L7, or no affinity.",
    },
    {
      title: 'Treating DNS failover as instant',
      explanation: "A health-checked DNS record changes quickly, but clients keep using the cached answer until the TTL expires, and some keep it longer. Long-lived connections never re-resolve at all until they reconnect. Measure failover end to end, and have the old region fail fast (refuse connections) so clients retry and re-resolve.",
    },
    {
      title: 'Failing over to a region that cannot absorb the load',
      explanation: "If two regions each run at 70% utilization, losing one sends 140% to the other, which then fails too. Global failover needs per-region headroom (or load shedding) sized for the loss of a region.",
    },
  ],
  bestPractices: [
    "Make replicas stateless and use affinity only as a performance optimization, never for correctness.",
    "When you do hash keys to replicas, use consistent or rendezvous hashing so membership changes move only the keys that must move.",
    "Prefer cookie affinity over source-IP affinity, give it a lifetime, and let it break when the target is unhealthy.",
    "Route globally on health and capacity, not only proximity: nearest healthy region with headroom, else spill.",
    "Size each region to absorb a failed region's traffic, and test failover time including DNS caching.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Users are pinned with `user % len(replicas)`. Replica `c` is removed. What is printed?',
      code: `package main

import "fmt"

func main() {
	replicas := []string{"a", "b", "c"}
	users := []int{10, 11, 12, 13, 14, 15}
	for _, u := range users {
		fmt.Print(replicas[u%len(replicas)])
	}
	fmt.Println()
	replicas = []string{"a", "b"} // c is removed
	for _, u := range users {
		fmt.Print(replicas[u%len(replicas)])
	}
	fmt.Println()
}`,
      answer: `bcabca
ababab`,
      explanation: "With three replicas the users map to b c a b c a. With two they map to a b a b a b. Only users 12 and 13 keep their replica: four of six users moved, although only two of them (11 and 14) were on `c`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does rendezvous hashing move only the dead replica\'s users when a replica is removed?',
      options: [
        'It stores every assignment in a table',
        'Each user picks the replica with the highest score for that user; removing a replica does not change any other replica\'s score',
        'It uses a cryptographic hash',
        'It rebalances users gradually over time',
      ],
      answer: 1,
      explanation: "The winner for a user only changes if the winning replica disappears. Scores for the remaining replicas are computed from the same inputs as before, so their order is unchanged.",
    },
    {
      kind: 'mcq',
      prompt: 'A team moves region failover from GeoDNS with a 300 s TTL to an anycast global load balancer. What is the main improvement?',
      options: [
        'Lower cost per request',
        'Failover no longer waits for cached DNS answers to expire, because the address stays the same and routing changes instead',
        'Users no longer need sessions',
        'It removes the need for per-region capacity headroom',
      ],
      answer: 1,
      explanation: "With anycast the client keeps the same IP; failover happens in routing or in the global proxy layer. Headroom is still needed: the surviving region gets the traffic either way.",
    },
    {
      kind: 'mcq',
      prompt: 'An app uses source-IP affinity at L4. One backend runs at 95% CPU while others idle, and the busy one\'s traffic comes almost entirely from a few addresses. Most likely cause?',
      options: [
        'A bug in round robin',
        'Many users behind a few NAT or proxy addresses are all hashed to the same backend',
        'Health checks are too frequent',
        'TLS is terminated at the balancer',
      ],
      answer: 1,
      explanation: "Source-IP hashing assigns whole NATs (offices, carrier gateways) to one backend. Use cookie-based affinity, or remove the need for affinity.",
    },
  ],
  exercises: [
    {
      id: 'b5-lb-pick-region',
      title: 'PickRegion: nearest healthy region with spillover',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the routing decision a global load balancer makes for one client. Each `Region` has the client's measured RTT, a health flag, and current utilization.",
        "1. Among **healthy** regions with `Utilization < 0.8`, return the one with the lowest `RTTms`.\n2. If every healthy region is at or above 0.8, **spill** to the healthy region with the lowest `Utilization`.\n3. If no region is healthy (or the slice is empty), return `\"\"`.",
        "Ties go to the earlier region in the slice.",
      ),
      starter: `package main

import "fmt"

type Region struct {
	Name        string
	RTTms       int     // measured round trip from this client to the region
	Healthy     bool    // region-level health check
	Utilization float64 // 0.0-1.0, current load relative to capacity
}

// PickRegion routes a client to a region:
//  1. among healthy regions with Utilization < 0.8, the lowest RTT wins;
//  2. if every healthy region is at or above 0.8, spill to the healthy
//     region with the lowest Utilization;
//  3. if no region is healthy, return "".
//
// Ties go to the earlier region in the slice.
func PickRegion(rs []Region) string {
	// TODO: implement the three rules above.
	return ""
}

func main() {
	rs := []Region{
		{"eu-west", 20, true, 0.85},
		{"us-east", 90, true, 0.40},
		{"ap-south", 160, true, 0.10},
	}
	fmt.Println(PickRegion(rs))
}`,
      solution: `package main

import "fmt"

type Region struct {
	Name        string
	RTTms       int     // measured round trip from this client to the region
	Healthy     bool    // region-level health check
	Utilization float64 // 0.0-1.0, current load relative to capacity
}

// PickRegion routes a client to a region:
//  1. among healthy regions with Utilization < 0.8, the lowest RTT wins;
//  2. if every healthy region is at or above 0.8, spill to the healthy
//     region with the lowest Utilization;
//  3. if no region is healthy, return "".
//
// Ties go to the earlier region in the slice.
func PickRegion(rs []Region) string {
	near, spill := -1, -1
	for i, r := range rs {
		if !r.Healthy {
			continue
		}
		if r.Utilization < 0.8 && (near == -1 || r.RTTms < rs[near].RTTms) {
			near = i
		}
		if spill == -1 || r.Utilization < rs[spill].Utilization {
			spill = i
		}
	}
	switch {
	case near != -1:
		return rs[near].Name
	case spill != -1:
		return rs[spill].Name
	}
	return ""
}

func main() {
	rs := []Region{
		{"eu-west", 20, true, 0.85},
		{"us-east", 90, true, 0.40},
		{"ap-south", 160, true, 0.10},
	}
	fmt.Println(PickRegion(rs))
}`,
      hints: [
        "Track two indexes in one pass: `near` (best low-utilization region by RTT) and `spill` (best healthy region by utilization). Start both at -1.",
        "Use strict `<` comparisons so the earlier region keeps a tie.",
        "Return `near` if set, else `spill` if set, else `\"\"`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPickRegion(t *testing.T) {
	tests := []struct {
		name string
		rs   []Region
		want string
	}{
		{"nearest healthy wins", []Region{{"eu", 20, true, 0.5}, {"us", 90, true, 0.1}}, "eu"},
		{"skip unhealthy nearest", []Region{{"eu", 20, false, 0.1}, {"us", 90, true, 0.1}}, "us"},
		{"skip hot nearest", []Region{{"eu", 20, true, 0.85}, {"us", 90, true, 0.4}, {"ap", 160, true, 0.1}}, "us"},
		{"0.8 counts as hot", []Region{{"eu", 20, true, 0.8}, {"us", 90, true, 0.79}}, "us"},
		{"all hot: least utilized", []Region{{"eu", 20, true, 0.95}, {"us", 90, true, 0.85}, {"ap", 160, false, 0.0}}, "us"},
		{"rtt tie: earlier wins", []Region{{"eu", 50, true, 0.2}, {"us", 50, true, 0.1}}, "eu"},
		{"none healthy", []Region{{"eu", 20, false, 0.1}, {"us", 90, false, 0.1}}, ""},
		{"empty", nil, ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := PickRegion(tc.rs); got != tc.want {
				t.Fatalf("PickRegion = %q, want %q", got, tc.want)
			}
		})
	}
}` },
      expectedOutputDescription: 'All table cases pass, including the 0.8 boundary, the all-hot spillover and the empty slice.',
    },
  ],
  realWorld: md(
    "- **NGINX** offers `ip_hash` and a generic `hash` directive (with a `consistent` parameter for ketama consistent hashing) for affinity in its open-source upstream module ([ngx_http_upstream_module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)).\n- **Kubernetes** Services support `sessionAffinity: ClientIP`, which pins by source IP with a configurable timeout ([Virtual IPs and Service Proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/)).\n- **Amazon Route 53** documents geolocation, latency-based, weighted and failover routing policies for DNS-level global balancing ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).\n- **Anycast** is how public resolvers and CDNs put the same address in many locations; RFC 4786 covers the operational practices ([RFC 4786](https://www.rfc-editor.org/rfc/rfc4786)).",
  ),
  goConnection: {
    lessons: ['l5-sessions', 'l5-redis', 'l5-websocket-hub', 'l2-interfaces'],
    note: md(
      "In Go, the clean way to avoid needing affinity is to put session storage behind an interface (`type SessionStore interface { Get(ctx, id) (Session, error); Put(...) }`) with a Redis implementation, so any replica can serve any request. When you do need key affinity (a WebSocket hub sharded by room), a rendezvous `Owner(key)` function like the one in the example is a few lines with `hash/fnv`, and the membership list it uses should come from service discovery and be swapped atomically (`atomic.Pointer[[]string]`).",
    ),
  },
  summary: [
    'Session affinity sends a user back to the same replica; it trades even load and easy failover for local state.',
    'hash % N affinity remaps most users when N changes; consistent or rendezvous hashing moves only the affected ones.',
    'Keep the authoritative session outside replica memory so affinity is an optimization, not a requirement.',
    'Global balancing picks a region first: GeoDNS is simple but bounded by TTLs; anycast fails over in routing.',
    'Route to the nearest healthy region with headroom, and size regions to absorb a failed neighbour.',
  ],
  furtherReading: [
    { title: 'NGINX: ngx_http_upstream_module (hash, ip_hash)', url: 'https://nginx.org/en/docs/http/ngx_http_upstream_module.html', kind: 'official' },
    { title: 'Kubernetes: Virtual IPs and Service Proxies (session affinity)', url: 'https://kubernetes.io/docs/reference/networking/virtual-ips/', kind: 'official' },
    { title: 'Amazon Route 53: Choosing a routing policy', url: 'https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html', kind: 'official' },
    { title: 'RFC 4786: Operation of Anycast Services', url: 'https://www.rfc-editor.org/rfc/rfc4786', kind: 'spec' },
    { title: 'RFC 7871: Client Subnet in DNS Queries', url: 'https://www.rfc-editor.org/rfc/rfc7871', kind: 'spec' },
  ],
  glossary: ['sd-sticky-session', 'sd-load-balancer', 'sd-consistent-hashing', 'sd-dns', 'sd-health-check', 'sd-l4-vs-l7', 'sd-rendezvous-hashing'],
  thinking: {
    model:
      "Affinity is a convenience, not a contract: it is a hint that the same replica probably has warm state for you. Global balancing is the same choice one level up, picking a region before picking a replica, and every region must be able to take its neighbour's users when the hint stops working.",
    questions: [
      "What would break if this user's next request landed on a different replica?",
      'Where does the authoritative session live, and is replica memory only a cache of it?',
      'When a replica or region is added or removed, how many users get remapped?',
      'How long does failover actually take: DNS TTLs and client caches, or routing convergence?',
      'If the nearest region fails, can the next one absorb its traffic on top of its own?',
    ],
    approach: [
      'List the state a request touches and move anything authoritative to a shared store, so affinity becomes optional.',
      'If you still want affinity (warm caches, websockets), use consistent or rendezvous hashing or a cookie, not hash % N or source IP.',
      'Pick the global mechanism by failover need: GeoDNS for simplicity with TTL-bound failover, anycast or a global load balancer for fast failover.',
      'Route to the nearest healthy region that has headroom, with explicit spillover rules.',
      'Size each region for its own peak plus the share it inherits when a neighbour fails, and test that failover path.',
    ],
    rulesOfThumb: [
      'If losing a replica logs users out, the session is in the wrong place.',
      'Source-IP stickiness breaks behind NAT and mobile networks; prefer a cookie or user id.',
      'Assume DNS failover takes minutes, not seconds, because resolvers and clients ignore low TTLs.',
      'Cross-region failover is only real if the receiving region has the capacity; measure it in a drill.',
    ],
    misconceptions: [
      {
        myth: 'Sticky sessions are needed to keep users logged in.',
        reality: 'Shared session storage or signed tokens remove the need; stickiness then only saves cache warm-up.',
      },
      {
        myth: 'Setting a 30-second DNS TTL gives 30-second failover.',
        reality: 'Many resolvers and clients cache longer; anycast or a global load balancer is needed for fast failover.',
      },
    ],
    models: ['where-is-the-state', 'what-if-it-fails', 'blast-radius'],
  },
}
