import type { Scene, SceneEntity, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Voice-notes app: people record short audio notes and listen to their friends' notes.
const users = (label = '4M daily users', count = 8): SceneEntity => ({ kind: 'users', x: -11, y: 0, count, label, sub: 'record and listen' })
const api = (label: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -2, y: 0, label, sub: 'Go API, 4 vCPU each', go: 'http.Server', load, ...extra,
})
const note = (label: string, sub?: string): SceneEntity => ({ kind: 'note', x: -11, y: -7, label, sub })
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: 7, y: -6, label: 'Postgres', sub: 'note metadata', load: 0.2, ...extra })
const storage = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'storage', x: 7, y: 4, label: 'Object storage', sub: 'audio files', ...extra })
const cdn = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'cdn', x: -2, y: 8, label: 'CDN', sub: 'serves audio', ...extra })
const cache = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'cache', x: -2, y: -7, label: 'Cache', sub: 'hot metadata', ...extra })

const fleet = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}) => api('8 × Go API', 0.56, { tags, ...extra })
const ALL_LINKS = {
  ua: { from: 'users', to: 'api' },
  ad: { from: 'api', to: 'db' },
  as: { from: 'api', to: 'storage' },
  sc: { from: 'storage', to: 'cdn' },
  cu: { from: 'cdn', to: 'users' },
}
const fullSystem = (extra: { users?: SceneEntity; api?: SceneEntity; db?: SceneEntity; storage?: SceneEntity; cdn?: SceneEntity; note?: SceneEntity; cache?: SceneEntity } = {}): Scene => ({
  entities: {
    users: extra.users ?? users(),
    api: extra.api ?? fleet(),
    db: extra.db ?? db(),
    storage: extra.storage ?? storage(),
    cdn: extra.cdn ?? cdn(),
    ...(extra.note ? { note: extra.note } : {}),
    ...(extra.cache ? { cache: extra.cache } : {}),
  },
  links: { ...ALL_LINKS, ...(extra.cache ? { ac: { from: 'api', to: 'cache' } } : {}) },
  flows: [
    { route: ['ua'], rate: 3, back: true },
    { route: ['ad'], kind: 'write', rate: 0.8 },
    { route: ['as'], kind: 'write', rate: 0.6 },
    { route: ['sc', 'cu'], kind: 'heavy', rate: 1.6 },
    ...(extra.cache ? [{ route: ['ac'], rate: 2, back: true }] : []),
  ],
})
const DONE = { avg: 1200, peak: 3600, servers: 8, storage: '526 TB/yr', egress: '2.3 Gbit/s' }

export const story: Story = {
  id: 'napkin-math',
  part: 'foundations',
  title: 'Napkin Math',
  summary: 'Turn daily users into requests per second, servers, storage and bandwidth before writing any code.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'avg', label: 'Average load', unit: 'rps' },
    { id: 'peak', label: 'Peak load', unit: 'rps' },
    { id: 'servers', label: 'API servers', unit: 'none' },
    { id: 'storage', label: 'New storage', unit: 'none' },
    { id: 'egress', label: 'Peak egress', unit: 'none' },
  ],
  legend: ['req', 'res', { kind: 'write', label: 'upload / write' }, { kind: 'heavy', label: 'audio download' }],
  goals: [
    { text: 'Daily users → requests per second', step: 1 },
    { text: 'Size for the peak, and split reads from writes', step: 2 },
    { text: 'Servers from a measured per-server number', step: 3 },
    { text: 'Storage, bandwidth and memory', step: 4 },
    { text: 'Little’s Law for concurrency', step: 7 },
    { text: 'Turning the estimate into a monthly bill', step: 8 },
    { text: 'Orders of magnitude worth remembering', step: 9 },
  ],
  steps: [
    {
      short: 'The question',
      chapter: 'setup',
      title: 'One server, or a hundred?',
      body: [
        'We are planning a voice-notes app with a Go backend. People record short audio notes and listen to their friends’ notes. Product expects **4 million daily active users**.',
        'Before choosing a database or drawing boxes, we want the **order of magnitude** of everything: requests, servers, bytes stored, bytes sent. Ten minutes and round numbers are enough.',
      ],
      callout: { kind: 'insight', text: 'An estimate that is off by 30% is fine. One that is off by 100× picks the wrong design.' },
      metrics: { avg: '—', peak: '—', servers: '?', storage: '—', egress: '—' },
      scene: {
        entities: {
          users: users(),
          api: api('Go API', 0, { state: 'ghost', sub: 'how many?' }),
          note: note('4M users. Then what?'),
        },
      },
    },
    {
      short: 'Per second',
      chapter: 'technique',
      title: 'Daily users → requests per second',
      predict: {
        question: '4 million users each make about 30 requests a day. Roughly how many requests per second is that on average?',
        hint: 'Round a day to 100,000 seconds.',
      },
      body: [
        'Each user opens the app a few times a day; all together that is about 30 API requests per user. 4,000,000 × 30 = **120 million requests a day**.',
        'A day has 86,400 seconds. Round it to **100,000** so the division is easy: 120,000,000 ÷ 100,000 = **1,200 requests per second** on average. (The exact answer is about 1,390; rounding made us 14% low, which is fine here.)',
      ],
      callout: { kind: 'tip', text: 'Shortcut: 1 million requests a day ≈ 12 per second (1,000,000 ÷ 86,400 ≈ 11.6).' },
      changes: ['+ 4M × 30 = 120M requests/day', '+ ÷ 100,000 s ≈ 1,200 req/s average'],
      metrics: { avg: 1200, peak: '—', servers: '?', storage: '—', egress: '—' },
      scene: {
        entities: { users: users(), api: api('Go API', 0.5, { sub: '1,200 req/s average' }), note: note('120M ÷ 100k = 1,200/s') },
        links: { ua: ALL_LINKS.ua },
        flows: [{ route: ['ua'], rate: 2, back: true }],
      },
      go: {
        code: `package main

import "fmt"

func main() {
	const (
		users         = 4_000_000
		reqsPerUser   = 30
		secondsPerDay = 100_000 // really 86,400: rounded for easy maths
		peakFactor    = 3
	)
	avg := users * reqsPerUser / secondsPerDay
	fmt.Println("average req/s:", avg)         // 1200
	fmt.Println("peak req/s:", avg*peakFactor) // 3600

	const noteBytes = 30 * 32_000 / 8 // 30 s of 32 kbit/s audio
	perDay := users * noteBytes
	fmt.Println("audio GB/day:", perDay/1_000_000_000) // 480
}`,
        caption: 'Napkin math as a tiny Go program: named constants make every assumption visible and easy to change when product gives you better numbers.',
        lesson: 'b1-est-back-of-envelope',
      },
    },
    {
      short: 'Peak',
      chapter: 'technique',
      title: 'Plan for the peak, and split the writes',
      body: [
        'Nobody uses an app evenly all day. Evenings are busy, nights are quiet. A common rule of thumb is a peak of 2–3× the average; we take 3×: 1,200 × 3 = **3,600 requests per second**.',
        'Writes and reads stress different things. Of each user’s 30 requests, 2 are writes (record a note, react to one): 8 million writes a day = 80 per second, **240 at peak**. The other 3,360 per second at peak are reads.',
      ],
      callout: { kind: 'warn', text: 'A system sized for its average falls over at exactly the hour most people use it.' },
      changes: ['+ Peak = 3 × 1,200 = 3,600 req/s', '+ Writes: 240/s at peak', '+ Reads: 3,360/s at peak', '~ One server: overloaded'],
      metrics: { avg: 1200, peak: 3600, servers: '?', storage: '—', egress: '—' },
      scene: {
        entities: {
          users: users(),
          api: api('Go API', 1, { state: 'hot', sub: '3,600 req/s at peak', tags: [{ text: 'overloaded', tone: 'red', icon: 'alert' }] }),
          db: db({ tags: [{ text: '240 writes/s', icon: 'database' }] }),
          note: note('peak = 3 × average'),
        },
        links: { ua: { ...ALL_LINKS.ua, fail: 0.25 }, ad: ALL_LINKS.ad },
        flows: [{ route: ['ua'], rate: 5, back: true }, { route: ['ad'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Servers',
      chapter: 'technique',
      title: 'How many API servers?',
      predict: {
        question: 'Peak is 3,600 requests per second and one instance handles 800. Are 5 instances enough?',
        hint: 'How busy would each one be, and what happens while one is being redeployed?',
      },
      body: [
        'We load-test one 4 vCPU instance of the Go API with its real database behind it: it keeps p99 under 100 ms up to about **800 requests per second**. That number is measured, not guessed.',
        '3,600 ÷ 800 = 4.5, so 5 servers would just cope. To run at about 70% busy: 3,600 ÷ 560 ≈ 6.4, so 7. One more so a server can fail or be redeployed: **8**. At peak each then handles 450 requests per second, 56% busy.',
      ],
      callout: { kind: 'tip', text: 'Servers = peak ÷ (measured capacity × target busy) + spares. All three numbers matter.' },
      changes: ['+ Measured: 800 req/s per instance', '~ 1 → 8 API servers', '~ Each 56% busy at peak'],
      metrics: { avg: 1200, peak: 3600, servers: 8, storage: '—', egress: '—' },
      scene: {
        entities: { users: users(), api: fleet([{ text: '450 req/s each', icon: 'gauge' }]), db: db(), note: note('3,600 ÷ 560 → 7, +1') },
        links: { ua: ALL_LINKS.ua, ad: ALL_LINKS.ad },
        flows: [{ route: ['ua'], rate: 4, back: true }, { route: ['ad'], kind: 'write', rate: 0.8 }],
      },
      go: {
        code: `func BenchmarkListNotes(b *testing.B) {
	h := newServer(newTestStore(b))
	req := httptest.NewRequest(http.MethodGet, "/notes?friend=42", nil)
	b.ReportAllocs()
	for b.Loop() {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			b.Fatalf("status %d", rec.Code)
		}
	}
}`,
        caption: 'A benchmark tells you the CPU cost of one request inside Go. The planning number still comes from a load test of a real instance, database included.',
        lesson: 'l3-benchmarks',
      },
    },
    {
      short: 'Storage',
      chapter: 'technique',
      title: 'How many bytes, every day, forever?',
      body: [
        'Say each user records one note a day, 30 seconds long. Voice at 32 kbit/s is 4 KB per second, so a note is 30 × 4 KB = **120 KB**. Every day: 4,000,000 × 120 KB = **480 GB** of audio.',
        'Over a year: 480 GB × 365 ≈ **175 TB**. Keeping three copies so a dead disk loses nothing: about **526 TB**, half a petabyte. Metadata is tiny next to it: 500 bytes × 4M notes = 2 GB a day, about 730 GB a year, which one Postgres server holds easily.',
      ],
      callout: { kind: 'insight', text: 'Requests come and go; bytes stay. Storage only grows, so estimate it per year, not per day. Managed object storage keeps the extra copies for you.' },
      changes: ['+ Object storage for audio', '+ 4M × 120 KB = 480 GB/day', '~ × 365 ≈ 175 TB, × 3 copies ≈ 526 TB'],
      metrics: { avg: 1200, peak: 3600, servers: 8, storage: '526 TB/yr', egress: '—' },
      scene: {
        entities: { users: users(), api: fleet(), db: db({ tags: [{ text: '730 GB/yr', icon: 'database' }] }), storage: storage({ state: 'new', tags: [{ text: '480 GB/day', icon: 'box' }] }), note: note('4M × 120 KB × 365') },
        links: { ua: ALL_LINKS.ua, ad: ALL_LINKS.ad, as: ALL_LINKS.as },
        flows: [{ route: ['ua'], rate: 3, back: true }, { route: ['ad'], kind: 'write', rate: 0.8 }, { route: ['as'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Bandwidth',
      chapter: 'technique',
      title: 'Bytes in, bytes out',
      body: [
        'Coming in is small: 480 GB a day ÷ 100,000 s = **4.8 MB/s**. Going out is the big one. If each user plays 20 notes a day: 4M × 20 × 120 KB = **9.6 TB a day**.',
        '9.6 TB ÷ 100,000 s = 96 MB/s. In bits (× 8) that is about 0.77 Gbit/s on average and **2.3 Gbit/s** at a 3× peak. That traffic should come from a CDN near the listeners, not through our 8 API servers.',
      ],
      callout: { kind: 'tip', text: 'Media apps often run out of bandwidth before CPU. Estimate bytes out, not just requests.' },
      changes: ['+ CDN in front of the audio', '+ In: 4.8 MB/s', '+ Out: 96 MB/s average, 2.3 Gbit/s peak'],
      metrics: DONE,
      scene: fullSystem({ cdn: cdn({ state: 'new', tags: [{ text: '2.3 Gbit/s peak', icon: 'globe' }] }), note: note('9.6 TB ÷ 100k s') }),
    },
    {
      short: 'Memory',
      chapter: 'insight',
      title: 'Will the hot data fit in memory?',
      predict: {
        question: 'Active users’ profiles (about 1 KB each) plus today’s note list (about 500 bytes per note): will that fit in one cache server’s memory?',
      },
      body: [
        'Every app open loads friends’ profiles and today’s notes list. Could a cache hold all of that? Profiles of active users: 4M × 1 KB = 4 GB. Today’s note metadata: 4M × 500 B = 2 GB. Together, **6 GB**.',
        'That fits in the memory of one ordinary cache server, with a second as a spare. No clever architecture needed.',
      ],
      callout: { kind: 'insight', text: 'Napkin math often says "smaller than you feared". That is just as useful as finding the big number.' },
      changes: ['+ Cache: 4 GB + 2 GB = 6 GB'],
      metrics: DONE,
      scene: fullSystem({ cache: cache({ state: 'new', tags: [{ text: '6 GB hot set', icon: 'zap' }] }) }),
    },
    {
      short: 'In flight',
      chapter: 'technique',
      title: 'How many requests at once?',
      body: [
        'Little’s Law: in flight = throughput × latency. At 3,600 requests per second and 50 ms each: 3,600 × 0.05 = **180 requests in flight**, about 23 per server.',
        'In Go each is a goroutine, so this is nothing. It also sizes the database pool: if every request makes one 5 ms query, 3,600 × 0.005 = 18 queries in flight across the fleet.',
      ],
      callout: { kind: 'tip', text: 'Concurrency numbers size pools and limits. Throughput alone does not tell you how many connections you need.' },
      changes: ['+ 180 in flight at peak', '+ ≈ 18 queries in flight'],
      metrics: DONE,
      scene: fullSystem({ api: fleet([{ text: '≈ 23 in flight each', icon: 'activity' }]), db: db({ tags: [{ text: '≈ 18 queries', icon: 'database' }] }), note: note('3,600 × 0.05 s = 180') }),
    },
    {
      short: 'Cost',
      chapter: 'insight',
      title: 'Turn the numbers into a monthly bill',
      predict: {
        question: 'Servers, stored audio, or bytes sent to listeners: which do you expect to be the biggest line on the monthly bill?',
        hint: 'Look at which number is measured in terabytes per day.',
      },
      body: [
        'Every estimate has a price. With illustrative cloud prices (they vary a lot by provider, region and contract): 8 API servers at about $150 a month each is **$1,200**. Stored audio at about $20 per TB-month, with redundancy included, starts small but reaches about **$3,500 a month** after a year of 175 TB, and keeps climbing.',
        'Bytes out are the surprise: 9.6 TB a day is about 290 TB a month. At $0.02–0.05 per GB through a CDN, that is **$6,000–15,000 a month**, more than everything else together. So the cheapest design change is not a faster server; it is a smaller file. Halving the bitrate to 16 kbit/s halves the biggest line on the bill.',
        'Write the estimate down with its assumptions. After launch, put the real numbers next to it (requests per user, note length, plays per day). The gap between forecast and actual is how your next estimate gets better.',
      ],
      callout: { kind: 'tip', text: 'Ask "what does each unit cost?" for the three things that scale with users: compute, stored bytes and bytes out. Then ask which assumption moves the biggest one.' },
      changes: ['+ Compute ≈ $1.2k/month', '+ Storage ≈ $3.5k/month after a year', '+ Egress ≈ $6–15k/month', '~ Bitrate is the biggest cost lever'],
      metrics: DONE,
      scene: fullSystem({
        api: fleet([{ text: '≈ $1.2k/mo', icon: 'gauge' }]),
        storage: storage({ tags: [{ text: '≈ $3.5k/mo, growing', tone: 'amber', icon: 'box' }] }),
        cdn: cdn({ state: 'hot', tags: [{ text: '≈ $6–15k/mo', tone: 'red', icon: 'globe' }] }),
        note: note('cost per unit × units'),
      }),
    },
    {
      short: 'Numbers',
      chapter: 'technique',
      title: 'A few numbers to keep in your head',
      body: [
        'Orders of magnitude, not exact values: reading main memory is about **100 ns**. A random read from an SSD is around **100 µs**. A round trip inside one data centre is around **0.5 ms**. A round trip across an ocean is around **100 ms**.',
        'For sizing: a day is about 10⁵ seconds, a month about 2.6 million. 2¹⁰ ≈ 1,000. One byte is 8 bits. A goroutine starts with a stack of a few kilobytes (a detail of the gc runtime), so tens of thousands are cheap.',
      ],
      callout: { kind: 'warn', text: 'Hardware changes; these are rough, order-of-magnitude figures. Use measured numbers whenever you have them.' },
      changes: ['~ Memory ~100 ns, SSD ~100 µs', '~ Same DC ~0.5 ms, ocean ~100 ms', '~ 1 day ≈ 10⁵ s'],
      metrics: DONE,
      scene: fullSystem({
        cache: cache({ tags: [{ text: 'RAM ~100 ns', icon: 'zap' }] }),
        db: db({ tags: [{ text: 'SSD ~100 µs', icon: 'database' }] }),
        api: fleet([{ text: 'same DC ~0.5 ms', icon: 'network' }]),
        users: users('4M daily users'),
      }),
    },
    {
      short: '10× growth',
      chapter: 'case',
      title: 'Case: what if it is ten times bigger?',
      body: [
        'Investors ask about 40 million daily users. Most numbers just scale by 10: 36,000 requests per second at peak, about 65 API servers at 70% busy, **23 Gbit/s** out, and 4.8 TB of audio a day: 1,752 TB a year, about **5.3 PB** with three copies.',
        'The stateless pieces grow by adding copies. The single Postgres primary is different: writes reach 2,400 per second at peak, and its data keeps growing. That is the part to design carefully: batching, replicas, or splitting the data.',
      ],
      callout: { kind: 'insight', text: 'Scale each number and ask what cannot simply be copied. That is usually where the design work is.' },
      changes: ['~ 4M → 40M daily users', '~ Peak 3,600 → 36,000 req/s', '~ Servers 8 → about 65', '~ Writes 240 → 2,400/s at peak'],
      metrics: { avg: 12000, peak: 36000, servers: '≈ 65', storage: '5.3 PB/yr', egress: '23 Gbit/s' },
      scene: fullSystem({
        users: users('40M daily users', 12),
        api: api('≈ 65 × Go API', 0.7, { tags: [{ text: 'add copies', tone: 'green', icon: 'check' }] }),
        db: db({ load: 0.88, state: 'hot', tags: [{ text: '2,400 writes/s', tone: 'red', icon: 'alert' }] }),
        storage: storage({ tags: [{ text: '5.3 PB/yr', icon: 'box' }] }),
        cdn: cdn({ tags: [{ text: '23 Gbit/s', icon: 'globe' }] }),
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Users × actions ÷ 100,000 s gives average requests per second; multiply by 2–3 for the peak. Servers = peak ÷ (measured capacity × target busy) + spares. Storage = items per day × size × 365 × copies. Estimate bytes out and memory too, use Little’s Law for concurrency, and price the result. Then ask which piece cannot simply be copied, and check the forecast against reality after launch.',
        'When the numbers say one machine will not do, you have two choices: **Vertical vs Horizontal**.',
      ],
      metrics: DONE,
      scene: fullSystem({ cache: cache() }),
    },
  ],
  lessons: ['b1-est-back-of-envelope', 'b8-method-estimation-drills', 'b5-perf-capacity-planning', 'b1-cs-memory-latency', 'l3-benchmarks'],
  goTakeaway:
    'Go makes napkin math cheap to check. Write the estimate as a small program with named constants so the assumptions are visible, measure the cost of one request with a `testing.B` benchmark (`for b.Loop()`), and confirm the per-instance capacity with a load test of the real service. Little’s Law turns your request rate into goroutines in flight and database connections, which tells you how to set `db.SetMaxOpenConns` before production tells you the hard way.',
  thinking: {
    model: 'Every big number is a chain of small, guessable ones: users × actions × size ÷ time. Get each link within a factor of two, keep the units, and the answer tells you which order of magnitude you are designing for.',
    questions: [
      'What is the unit of demand (requests, writes, bytes) and how much does one user generate per day?',
      'What is the peak, and how much bigger than the average is it?',
      'What does one instance handle, and was that measured or guessed?',
      'Which number grows forever (stored bytes) and which comes and goes (requests)?',
      'Which resource runs out first: CPU, memory, disk, bandwidth, or one write path?',
      'What does it cost per month, and which assumption moves the biggest line?',
    ],
    approach: [
      'Write down the inputs as named, round assumptions you can change later.',
      'Convert to per second (÷ 100,000) and multiply by a peak factor; split reads from writes.',
      'Size servers from a measured per-instance number, a target busy share and spares.',
      'Estimate storage per year with copies, bytes out at peak, and the hot set in memory.',
      'Price compute, storage and egress, then scale everything by 10× and find what cannot simply be copied.',
    ],
    rulesOfThumb: [
      '1 million requests a day is about 12 per second on average.',
      'Peak is usually 2–3× the average; spiky consumer or event-driven traffic can be 10× or more.',
      'For media apps, bandwidth and storage usually cost more than compute.',
      'If two estimates differ by less than 2×, the design usually does not change; if they differ by 10×, it does.',
    ],
    misconceptions: [
      { myth: 'Estimates need exact inputs to be useful.', reality: 'Round numbers within a factor of two are enough to choose between designs that differ by 10× or 100×.' },
      { myth: 'Requests per second is the number that matters most.', reality: 'Often the binding limit is bytes stored, bytes out, or a single write path, not request count.' },
    ],
    models: ['estimate-first', 'find-the-bottleneck', 'read-write-ratio'],
  },
  modelNote: 'A conceptual model: all inputs (users, requests per user, note size, per-server capacity) are illustrative assumptions, and the latency figures are order-of-magnitude only. Prices are rough illustrations, not quotes from any provider.',
}
