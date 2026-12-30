import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-net-dns',
	moduleId: 'b1-m2-networking',
	title: 'DNS',
	minutes: 12,
	glossary: ['sd-dns', 'sd-ttl', 'sd-udp', 'sd-negative-caching', 'sd-service-discovery', 'sd-ndots'],
	objectives: [
		'Trace a name lookup from stub resolver through recursive resolver, root, TLD and authoritative servers',
		'Explain record types (A, AAAA, CNAME, NS, MX, TXT) and what TTL controls',
		'Reason about caching at every layer and why DNS changes "take time to propagate"',
		'Use DNS deliberately in designs: low TTLs before migrations, DNS-based load distribution, failure modes',
	],
	skills: ['cs-foundations', 'networking'],
	intro: `Programs connect to IP addresses; people and configs use **names**. The **Domain Name System** ([RFC 1034](https://www.rfc-editor.org/rfc/rfc1034), [RFC 1035](https://www.rfc-editor.org/rfc/rfc1035)) is a globally distributed, hierarchical, heavily cached database that maps names like \`www.example.com\` to records such as IPv4 (\`A\`) and IPv6 (\`AAAA\`) addresses.

No single server knows every name. Authority is **delegated** down the tree: the root zone knows which servers run \`com.\`, the \`com.\` servers know which servers are authoritative for \`example.com.\`, and those answer for names inside it. A **recursive resolver** (your ISP's, your cloud's, or a public one) walks that chain for you and **caches** every answer for as long as its **TTL** (time to live) allows.

Caching is what makes DNS fast and scalable — most lookups never leave a nearby resolver — and it is also why a DNS change is not instant: everyone who cached the old answer keeps using it until the TTL runs out.`,
	analogy: `Looking up a phone number in a city you've never called. You ask your office receptionist (the **recursive resolver**). They don't know, so they ask the national directory (**root**): "try the regional directory for that city" (**TLD referral**). The regional directory says "that company has its own switchboard" (**NS referral**). The switchboard (**authoritative server**) gives the number. The receptionist writes it on a sticky note with an expiry date (**TTL**) and answers everyone else in the office from the note until it expires.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'dns-resolution' } },
		caption: `Follow one lookup: stub resolver → recursive resolver → root → TLD → authoritative, then the answer flowing back and being cached at each layer. Repeat the lookup to see cache hits. A **model**: real resolvers also cache negative answers, validate DNSSEC and query several servers in parallel.`,
	},
	internals: `### Who does what
- **Stub resolver**: the small client in your OS or language runtime. It sends one recursive query to a configured resolver (on Linux, from \`/etc/resolv.conf\`).
- **Recursive resolver**: does the iterative work — asks a root server, follows the **NS referral** to the TLD servers, follows the next referral to the domain's authoritative servers — and caches everything.
- **Root servers**: 13 named root server identities (\`a.root-servers.net\` … \`m.root-servers.net\`), each served by many anycast instances worldwide ([IANA](https://www.iana.org/domains/root/servers)).
- **Authoritative servers**: hold the zone's records (your DNS provider).

### Records
| Type | Meaning |
|---|---|
| A / AAAA | IPv4 / IPv6 address |
| CNAME | This name is an alias of another name (resolve that instead) |
| NS | These servers are authoritative for this zone (delegation) |
| MX | Mail servers for the domain |
| TXT | Arbitrary text (domain verification, SPF) |
| SRV | Host and port for a service (used by some service-discovery systems) |

### TTL and caching
Every record carries a TTL in seconds. A cache may reuse the record until the TTL expires, and when it answers others it hands out the **remaining** TTL. Caches exist in browsers, operating systems, recursive resolvers and sometimes inside applications. Delegation records at the TLD often have long TTLs (days), so after the first lookup the resolver usually skips the root and TLD entirely. **Negative answers** (NXDOMAIN, "no such name") are cached too, for a time derived from the zone's SOA record ([RFC 2308](https://www.rfc-editor.org/rfc/rfc2308)).

### Transport
DNS queries normally go over **UDP port 53** — one small datagram each way, no handshake. Large responses (or zone transfers) fall back to **TCP**. Encrypted variants exist: DNS over TLS and DNS over HTTPS ([RFC 8484](https://www.rfc-editor.org/rfc/rfc8484)).

### Go specifics
Go has a **pure-Go resolver** and can use the system's (cgo) resolver; \`GODEBUG=netdns=go\` or \`netdns=cgo\` forces one (see [package net](https://pkg.go.dev/net)). Go's \`net\` package does not keep its own DNS cache: caching comes from the OS (e.g. systemd-resolved) and the recursive resolver. And \`net/http\` **reuses connections**, so a long-lived keep-alive connection keeps talking to the old IP after DNS changes until that connection closes.`,
	deepDive: `**DNS as a load-distribution tool.** An authoritative server can return several A records (clients usually try them in turn), or different answers by client location (GeoDNS) or by health checks (failover). It is coarse: you don't control client caches, TTLs are sometimes ignored or clamped, and one resolver may front thousands of users. That's why DNS usually points at a **load balancer** or an anycast edge, and fine-grained balancing happens there.

**CNAME chains and apex records.** A CNAME can't coexist with other records at the same name, so the zone apex (\`example.com\` itself, which has SOA and NS) can't be a CNAME; providers offer proprietary "ALIAS/ANAME" flattening instead. Each CNAME hop may cost another lookup.`,
	tradeoffs: `- **Short TTL** (30–60 s): changes and failovers take effect quickly, but more queries hit your authoritative servers and more client lookups miss cache (adding latency). **Long TTL** (hours): fast, cheap, resilient to DNS provider outages — but a bad record sticks around for hours.
- Common practice: keep TTLs moderate in steady state and **lower them well before** a planned migration (at least one old-TTL in advance), then raise them again after.
- **DNS-based failover vs load balancer failover**: DNS needs no extra hop but reacts at TTL speed and depends on client behavior; a load balancer reacts in seconds but is another component (and needs its own redundancy).
- **Public vs private resolvers**: running your own (or using your cloud's) gives control and internal names; public resolvers are convenient but are another dependency outside your control.`,
	example: {
		code: `package main

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// A toy DNS record: an answer (A) or a referral (NS) to a server closer to the answer.
type record struct {
	kind string // "A" or "NS"
	data string // an IP for A, a server name for NS
	ttl  time.Duration
}

// Each name server knows only its own zone: the root knows who runs "com.",
// the .com servers know who runs "example.com.", and so on.
var servers = map[string]map[string]record{
	"root":    {"com.": {"NS", "tld-com", 48 * time.Hour}},
	"tld-com": {"example.com.": {"NS", "ns1.example", 48 * time.Hour}},
	"ns1.example": {
		"www.example.com.": {"A", "192.0.2.10", 5 * time.Minute},
		"api.example.com.": {"A", "192.0.2.20", 30 * time.Second},
	},
}

var errNXDomain = errors.New("NXDOMAIN")

// ask returns the server's most specific record for name: an answer or a referral.
func ask(server, name string) (string, record, error) {
	best, bestRec := "", record{}
	for owner, rec := range servers[server] {
		if (name == owner || strings.HasSuffix(name, "."+owner)) && len(owner) > len(best) {
			best, bestRec = owner, rec
		}
	}
	if best == "" {
		return "", record{}, errNXDomain
	}
	return best, bestRec, nil
}

type cached struct {
	rec     record
	expires time.Time
}

// Resolver is a caching recursive resolver with an injected clock.
type Resolver struct {
	now     func() time.Time
	cache   map[string]cached // key: owner name
	queries int
}

func (r *Resolver) get(owner string) (record, bool) {
	c, ok := r.cache[owner]
	if !ok || !r.now().Before(c.expires) {
		return record{}, false
	}
	return c.rec, true
}

func (r *Resolver) Lookup(name string) (string, error) {
	if rec, ok := r.get(name); ok && rec.kind == "A" {
		fmt.Println("  cache hit")
		return rec.data, nil
	}
	// Start at the closest zone whose NS referral is still cached, else at the root.
	server := "root"
	for zone := name; zone != ""; {
		if rec, ok := r.get(zone); ok && rec.kind == "NS" {
			server = rec.data
			break
		}
		_, zone, _ = strings.Cut(zone, ".")
	}
	for {
		r.queries++
		owner, rec, err := ask(server, name)
		if err != nil {
			fmt.Printf("  ask %-11s -> %v\\n", server, err)
			return "", err
		}
		fmt.Printf("  ask %-11s -> %s %s %s (ttl %v)\\n", server, owner, rec.kind, rec.data, rec.ttl)
		r.cache[owner] = cached{rec, r.now().Add(rec.ttl)}
		if rec.kind == "A" {
			return rec.data, nil
		}
		server = rec.data // follow the referral
	}
}

func main() {
	clock := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	r := &Resolver{now: func() time.Time { return clock }, cache: map[string]cached{}}

	lookup := func(name string) {
		fmt.Println(clock.Format("Jan 2 15:04"), "lookup", name)
		before := r.queries
		ip, err := r.Lookup(name)
		if err != nil {
			ip = "error: " + err.Error()
		}
		fmt.Printf("  => %s (%d queries)\\n", ip, r.queries-before)
	}
	lookup("www.example.com.")  // cold cache: root -> .com -> authoritative
	lookup("www.example.com.")  // answer cached for its TTL
	lookup("api.example.com.")  // NS for example.com. is cached: one query
	lookup("nope.example.com.") // the authoritative server says it doesn't exist
	clock = clock.Add(6 * time.Minute)
	lookup("www.example.com.") // A expired (ttl 5m), referrals still valid
	clock = clock.Add(72 * time.Hour)
	lookup("www.example.com.") // everything expired: full walk again
}
`,
		runnable: true,
		expectedOutput: `Jan 1 12:00 lookup www.example.com.
  ask root        -> com. NS tld-com (ttl 48h0m0s)
  ask tld-com     -> example.com. NS ns1.example (ttl 48h0m0s)
  ask ns1.example -> www.example.com. A 192.0.2.10 (ttl 5m0s)
  => 192.0.2.10 (3 queries)
Jan 1 12:00 lookup www.example.com.
  cache hit
  => 192.0.2.10 (0 queries)
Jan 1 12:00 lookup api.example.com.
  ask ns1.example -> api.example.com. A 192.0.2.20 (ttl 30s)
  => 192.0.2.20 (1 queries)
Jan 1 12:00 lookup nope.example.com.
  ask ns1.example -> NXDOMAIN
  => error: NXDOMAIN (1 queries)
Jan 1 12:06 lookup www.example.com.
  ask ns1.example -> www.example.com. A 192.0.2.10 (ttl 5m0s)
  => 192.0.2.10 (1 queries)
Jan 4 12:06 lookup www.example.com.
  ask root        -> com. NS tld-com (ttl 48h0m0s)
  ask tld-com     -> example.com. NS ns1.example (ttl 48h0m0s)
  ask ns1.example -> www.example.com. A 192.0.2.10 (ttl 5m0s)
  => 192.0.2.10 (3 queries)`,
	},
	walkthrough: [
		{ lines: [10, 26], text: 'A toy DNS tree. Each "server" knows only its own zone: the root delegates `com.` to `tld-com`, which delegates `example.com.` to `ns1.example`, which holds the actual A records. Delegations have long TTLs (48h), answers short ones (5m, 30s) — typical of real zones.' },
		{ lines: [28, 42], text: '`ask` plays one server: return the most specific record it has for the name — an **answer** (A) or a **referral** (NS) — or NXDOMAIN if it has nothing. Documentation addresses (192.0.2.0/24, RFC 5737) stand in for real IPs.' },
		{ lines: [44, 62], text: 'The recursive resolver: a cache keyed by owner name, each entry with an absolute expiry computed from the TTL. The clock is a function, so the program is deterministic and you can "fast-forward" time.' },
		{ lines: [64, 77], text: 'Lookup first checks for a cached answer. Otherwise it starts from the **closest cached referral**, walking up the name (`www.example.com.` → `example.com.` → `com.`), falling back to the root.' },
		{ lines: [78, 91], text: 'The iterative loop: ask, cache whatever comes back for its TTL, follow referrals until an answer (or an error) arrives.' },
		{ lines: [107, 110], text: 'Cold lookup: 3 queries (root, TLD, authoritative). Repeat: 0 queries. A sibling name: 1 query, because the delegation for `example.com.` is cached. A nonexistent name: the authoritative server says NXDOMAIN (real resolvers would cache that negative answer too).' },
		{ lines: [111, 114], text: 'After 6 minutes the 5-minute A record has expired but the 48-hour referrals have not: 1 query. After 3 more days everything has expired: the full walk again.' },
	],
	failureExperiment: {
		instructions: `Simulate a **migration with a stale cache** in the example (it's all in-memory, so you can rewrite DNS at will):

1. After the first two lookups, "move" the server: set \`servers["ns1.example"]["www.example.com."] = record{"A", "198.51.100.77", 5 * time.Minute}\`. Look it up again immediately. You still get \`192.0.2.10\` — the old IP — from cache. Advance the clock by 5 minutes and look again: now the new IP.
2. Change the TTL of \`www\` to \`24 * time.Hour\` and repeat. How long would users be stuck on the old (possibly decommissioned) server? This is why teams **lower TTLs before** a migration.
3. Make the authoritative server "down": \`delete(servers, "ns1.example")\` after the first lookup. Lookups for \`www\` keep working until the cached answer expires, then fail. Caching is also an availability feature.

Bonus (real-world): an application that caches DNS forever, or a keep-alive connection that never closes, ignores TTLs entirely — the same stale-IP outage with no expiry.`,
	},
	production: `- **Plan TTLs**: moderate in steady state, lowered ahead of migrations; never rely on a change being instant.
- **Monitor resolution**: DNS failures look like "no such host" or timeouts at connection time; alert on lookup error rates.
- **Watch for stale connections**: after a DNS change, pooled keep-alive connections keep using old IPs. Set \`IdleConnTimeout\` / max connection age, or rotate connections, for services that move.
- **Resolver load and latency**: in Kubernetes, the cluster DNS (CoreDNS) is on the hot path of every new connection; search-domain expansion (\`ndots\`) can multiply queries. Cache or use fully-qualified names (trailing dot) for hot external hosts.
- **Security**: DNS responses can be spoofed or hijacked; DNSSEC authenticates records, DoT/DoH encrypts the stub-to-resolver hop. Protect your registrar and DNS provider accounts — they control where your traffic goes.`,
	mistakes: [
		{
			title: 'Caching DNS results forever in the application',
			wrong: `ip := lookupOnce(host) // stored at startup, used for days`,
			right: `// Let the resolver/OS cache honor TTLs; resolve when you (re)connect.
conn, err := net.Dial("tcp", net.JoinHostPort(host, "443"))`,
			explanation: 'Ignoring TTLs means the program keeps sending traffic to an IP that may have been reassigned during a failover or migration. Some older runtimes cached DNS indefinitely by default and caused exactly these outages.',
		},
		{
			title: 'Expecting a DNS change to take effect immediately',
			explanation: 'Every resolver that cached the old record serves it until its TTL expires (and a few misbehaving ones hold it longer). Lower the TTL in advance, keep the old target running until the old TTL has passed, then switch.',
		},
		{
			title: 'Using DNS round-robin as your only load balancer',
			explanation: 'Clients and resolvers cache answers and may always pick the first address, so load is uneven, and a dead server stays in rotation until TTLs expire. Use DNS to reach a load balancer (or anycast edge); let that balance and health-check.',
		},
	],
	bestPractices: [
		'Resolve names at connection time and let the resolver cache honor TTLs; don\'t build your own permanent cache.',
		'Lower TTLs at least one old-TTL before a planned change; keep the old target alive until caches expire.',
		'Point DNS at load balancers or anycast edges, not at individual servers.',
		'Use fully qualified names (trailing dot) for hot external hosts in environments with search domains.',
		'Treat your DNS provider and registrar as critical infrastructure: redundancy, access control, monitoring.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A recursive resolver has just resolved `www.example.com`. A minute later a client asks it for `api.example.com`, which it has never seen. Typically, which servers does it ask?',
			options: [
				'Root, then .com, then example.com\'s authoritative server',
				'Only example.com\'s authoritative server — the NS referral for example.com is still cached',
				'None — it already knows every name under example.com',
				'Only the root server',
			],
			answer: 1,
			explanation: 'The resolver cached the NS records for `example.com.` (with a long TTL) during the first lookup, so it can go straight to the authoritative servers. It does not know `api` until it asks.',
		},
		{
			kind: 'mcq',
			prompt: 'You change the A record for `shop.example.com` (TTL 3600) to point at a new server. When will all users reach the new server?',
			options: ['Immediately', 'Within about an hour, as cached copies expire (longer for misbehaving caches or long-lived connections)', 'After exactly 24 hours', 'Only after users clear their browser cache'],
			answer: 1,
			explanation: 'Caches may keep the old answer for up to the TTL from when they fetched it. Clients holding open connections may keep using the old IP even longer.',
		},
		{
			kind: 'predict',
			prompt: 'A record was cached at `t0` with TTL 300 s. The cache serves it while `now.Before(expires)`. What does this print?',
			code: `package main

import (
	"fmt"
	"time"
)

func main() {
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	expires := t0.Add(300 * time.Second)
	for _, s := range []int{299, 300, 301} {
		now := t0.Add(time.Duration(s) * time.Second)
		fmt.Print(now.Before(expires), " ")
	}
	fmt.Println()
}
`,
			answer: 'true false false',
			explanation: 'At exactly the expiry instant, `now.Before(expires)` is false: the entry is expired. Off-by-one at the TTL boundary is a classic cache bug — decide and test the boundary explicitly.',
		},
		{
			kind: 'findbug',
			prompt: 'This helper caused an outage after the database failed over to a new IP. Click a line responsible.',
			code: `var ipCache = map[string]string{}

func resolve(host string) (string, error) {
	if ip, ok := ipCache[host]; ok {
		return ip, nil
	}
	addrs, err := net.LookupHost(host)
	if err != nil {
		return "", err
	}
	ipCache[host] = addrs[0]
	return addrs[0], nil
}
`,
			bugLines: [4, 11],
			explanation: 'The result is cached in a plain map with **no TTL**, so after a failover the process keeps returning the old IP until it restarts. (The unsynchronized map is also a data race if called from multiple goroutines.) Let the resolver cache with TTLs, or store an expiry with each entry.',
		},
	],
	exercises: [
		{
			id: 'b1-dns-ttl-cache',
			title: 'A TTL cache with an injected clock',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement the core of a caching resolver:

- \`Set(name, ip string, ttl time.Duration)\` stores the answer until \`now + ttl\`. A \`ttl <= 0\` means **do not cache** (and removes any existing entry).
- \`Get(name) (string, bool)\` returns the IP only if \`now\` is strictly before the expiry; expired entries are removed.
- \`Remaining(name) time.Duration\` returns the TTL left (what a resolver would hand to its own clients), or 0 if absent or expired.

Always use the injected \`c.now()\` — never \`time.Now()\` — so tests can control time.`,
			starter: `package main

import (
	"fmt"
	"time"
)

type entry struct {
	ip      string
	expires time.Time
}

// Cache stores DNS answers until their TTL runs out. The clock is injected.
type Cache struct {
	now     func() time.Time
	entries map[string]entry
}

func NewCache(now func() time.Time) *Cache {
	return &Cache{now: now, entries: map[string]entry{}}
}

// Set caches ip for name for ttl. A ttl <= 0 means "do not cache".
func (c *Cache) Set(name, ip string, ttl time.Duration) {
	// TODO: record the expiry time using c.now()
	c.entries[name] = entry{ip: ip}
}

// Get returns the cached ip if it has not expired. Expired entries are removed.
func (c *Cache) Get(name string) (string, bool) {
	// TODO: check expiry
	e, ok := c.entries[name]
	return e.ip, ok
}

// Remaining returns the TTL left for name (what a resolver passes downstream), or 0.
func (c *Cache) Remaining(name string) time.Duration {
	// TODO
	return 0
}

func main() {
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	c := NewCache(func() time.Time { return t })
	c.Set("www.example.com.", "192.0.2.10", 300*time.Second)
	t = t.Add(100 * time.Second)
	fmt.Println(c.Get("www.example.com."))
	fmt.Println(c.Remaining("www.example.com."))
	t = t.Add(200 * time.Second)
	fmt.Println(c.Get("www.example.com."))
}
`,
			solution: `package main

import (
	"fmt"
	"time"
)

type entry struct {
	ip      string
	expires time.Time
}

// Cache stores DNS answers until their TTL runs out. The clock is injected.
type Cache struct {
	now     func() time.Time
	entries map[string]entry
}

func NewCache(now func() time.Time) *Cache {
	return &Cache{now: now, entries: map[string]entry{}}
}

// Set caches ip for name for ttl. A ttl <= 0 means "do not cache".
func (c *Cache) Set(name, ip string, ttl time.Duration) {
	if ttl <= 0 {
		delete(c.entries, name)
		return
	}
	c.entries[name] = entry{ip: ip, expires: c.now().Add(ttl)}
}

// Get returns the cached ip if it has not expired. Expired entries are removed.
func (c *Cache) Get(name string) (string, bool) {
	e, ok := c.entries[name]
	if !ok {
		return "", false
	}
	if !c.now().Before(e.expires) {
		delete(c.entries, name)
		return "", false
	}
	return e.ip, true
}

// Remaining returns the TTL left for name (what a resolver passes downstream), or 0.
func (c *Cache) Remaining(name string) time.Duration {
	if _, ok := c.Get(name); !ok {
		return 0
	}
	return c.entries[name].expires.Sub(c.now())
}

func main() {
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	c := NewCache(func() time.Time { return t })
	c.Set("www.example.com.", "192.0.2.10", 300*time.Second)
	t = t.Add(100 * time.Second)
	fmt.Println(c.Get("www.example.com."))
	fmt.Println(c.Remaining("www.example.com."))
	t = t.Add(200 * time.Second)
	fmt.Println(c.Get("www.example.com."))
}
`,
			hints: [
				'Store `expires: c.now().Add(ttl)` in `Set`.',
				'In `Get`, an entry is valid only while `c.now().Before(e.expires)`; otherwise `delete` it and report a miss.',
				'`Remaining` can call `Get` first (which handles expiry) and then return `expires.Sub(c.now())`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"testing"
	"time"
)

func TestCache(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	c := NewCache(func() time.Time { return now })

	if _, ok := c.Get("a."); ok {
		t.Fatal("Get on empty cache: want miss")
	}
	c.Set("a.", "192.0.2.1", 60*time.Second)
	c.Set("b.", "192.0.2.2", 10*time.Second)
	if ip, ok := c.Get("a."); !ok || ip != "192.0.2.1" {
		t.Fatalf("Get(a.) = %q, %v; want 192.0.2.1, true", ip, ok)
	}

	now = now.Add(9 * time.Second)
	if ip, ok := c.Get("b."); !ok || ip != "192.0.2.2" {
		t.Fatalf("after 9s, Get(b.) = %q, %v; want hit (ttl 10s)", ip, ok)
	}
	if got := c.Remaining("a."); got != 51*time.Second {
		t.Fatalf("Remaining(a.) after 9s = %v, want 51s", got)
	}

	now = now.Add(1 * time.Second) // exactly at b's expiry
	if _, ok := c.Get("b."); ok {
		t.Fatal("at exactly ttl, Get(b.) must miss (expired)")
	}
	if got := c.Remaining("b."); got != 0 {
		t.Fatalf("Remaining of expired entry = %v, want 0", got)
	}

	c.Set("a.", "192.0.2.99", 5*time.Second) // a new answer replaces the old one
	if ip, _ := c.Get("a."); ip != "192.0.2.99" {
		t.Fatalf("after re-Set, Get(a.) = %q, want 192.0.2.99", ip)
	}
	now = now.Add(5 * time.Second)
	if _, ok := c.Get("a."); ok {
		t.Fatal("re-Set entry must expire after its own ttl")
	}

	c.Set("z.", "192.0.2.3", 0)
	if _, ok := c.Get("z."); ok {
		t.Fatal("ttl 0 must not be cached")
	}
	if got := c.Remaining("missing."); got != 0 {
		t.Fatalf("Remaining(missing.) = %v, want 0", got)
	}
}
`,
			},
			expectedOutputDescription: 'Entries are served until (but not at) their expiry, `Remaining` counts down, re-setting replaces the entry, and TTL 0 is never cached.',
		},
	],
	realWorld: `- The DNS root is served by 13 named root server identities operated by independent organizations, each with many anycast instances ([IANA root servers list](https://www.iana.org/domains/root/servers)).
- Kubernetes gives every Service a DNS name resolved by the cluster DNS, so service discovery inside a cluster is "just DNS" — with all of this lesson's caching behavior.
- Generic pattern: CDNs and global load balancers answer DNS queries with an address close to the user (GeoDNS or anycast), so the first step of every page load already does traffic steering.
- Generic pattern: before a data-center or provider migration, teams lower TTLs days in advance, migrate, verify, then raise TTLs again.`,
	goConnection: {
		lessons: ['l2-maps', 'l2-structs-constructors', 'l3-time-basics', 'l3-di-constructor', 'l4-mutex'],
		note: `A DNS cache in Go is a map of structs with an expiry, a constructor that injects the clock (\`func() time.Time\`) for deterministic tests, and — once more than one goroutine uses it — a \`sync.Mutex\` or \`sync.RWMutex\`. The same "TTL cache with injected clock" shape reappears for HTTP caches, session stores and rate limiters.`,
	},
	summary: [
		'DNS is a hierarchical, delegated, cached database: root → TLD → authoritative, walked by a recursive resolver.',
		'Records (A, AAAA, CNAME, NS, MX, TXT) carry TTLs; every cache may reuse an answer until its TTL expires.',
		'Referrals have long TTLs, so most lookups skip the root and TLD; negative answers are cached too.',
		'DNS changes propagate at TTL speed — lower TTLs before migrations; long-lived connections ignore DNS entirely.',
		'Queries use UDP port 53 by default, TCP for large responses; DoT/DoH encrypt the client hop.',
	],
	furtherReading: [
		{ title: 'RFC 1034: Domain Names — Concepts and Facilities', url: 'https://www.rfc-editor.org/rfc/rfc1034', kind: 'spec' },
		{ title: 'RFC 1035: Domain Names — Implementation and Specification', url: 'https://www.rfc-editor.org/rfc/rfc1035', kind: 'spec' },
		{ title: 'RFC 2308: Negative Caching of DNS Queries', url: 'https://www.rfc-editor.org/rfc/rfc2308', kind: 'spec' },
		{ title: 'MDN: DNS', url: 'https://developer.mozilla.org/en-US/docs/Glossary/DNS', kind: 'official' },
		{ title: 'net package: Name Resolution', url: 'https://pkg.go.dev/net', kind: 'package' },
	],
	thinking: {
		model: 'DNS is a giant, delegated, cached phone book where every answer comes with a "good until" stamp (the TTL). Anyone who copied the answer keeps using it until the stamp expires, so a DNS change is never instant: it spreads at the speed of the longest TTL that anyone cached.',
		questions: [
			'What is the TTL on this record right now, and how long ago could someone have cached it?',
			'Which caches sit between my code and the authoritative server (app, OS, recursive resolver, connection pool)?',
			'Do long-lived connections ignore DNS entirely once established?',
			'What happens to my service if DNS is slow or unreachable?',
			'Is DNS being asked to do load balancing or failover it cannot do well?',
		],
		approach: [
			'Trace the lookup chain: application cache, OS resolver, recursive resolver, then root, TLD and authoritative servers.',
			'For any planned change, lower the TTL at least one old-TTL period ahead, make the change, then raise it again.',
			'Keep the old target working until the old TTL plus connection lifetimes have passed.',
			'Check pooled clients: set a maximum connection lifetime so they eventually re-resolve.',
			'Verify with `dig` against several resolvers, not only your own machine.',
		],
		rulesOfThumb: [
			'Plan migrations in TTL units: the old answer can live for at least one full TTL after you change it.',
			'Do not cache DNS answers forever in the application; respect the TTL or let the OS resolver do it.',
			'DNS round-robin spreads load roughly but cannot see health; put a real load balancer behind the name for failover.',
			'Negative answers (NXDOMAIN) are cached too, so creating a record right after someone looked it up can still take time to show.',
		],
		misconceptions: [
			{ myth: 'DNS changes "propagate" across the internet and take 24 to 48 hours.', reality: 'Nothing is pushed. Each cache refetches when its copy expires, so the delay is set by the TTLs you chose earlier.' },
		],
		models: ['where-is-the-state', 'what-if-it-fails', 'follow-one-request'],
	},
}
