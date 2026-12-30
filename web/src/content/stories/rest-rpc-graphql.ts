import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Laid out in screen space: sx grows to the right of the screen, sy grows down it.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const phone = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', ...at(-17, 0), label: 'Podcast app', sub: '4G · 300 ms round trip', ...extra,
})
const api = (sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...at(0, 0), label: 'Go API', sub, go: 'http.Server', load: 0.3, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...at(15, 9), label: 'catalog db', sub: 'shows, episodes, hosts', load: 0.25, ...extra,
})
const recs = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(15, -12), label: 'recommendations', sub: 'Go · gRPC server', go: 'grpc.Server', load: 0.3, ...extra,
})
const baseLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  pa: { from: 'phone', to: 'api', label: 'HTTPS + JSON', ...extra.pa },
  ad: { from: 'api', to: 'db', ...extra.ad },
})
const simple = (apiSub: string, apiTag?: string): Scene => ({
  entities: {
    phone: phone(),
    api: api(apiSub, apiTag ? { tags: [{ text: apiTag, icon: 'network' }] } : {}),
    db: db(),
  },
  links: baseLinks(),
  flows: [
    { route: ['pa'], rate: 1.2, back: true },
    { route: ['ad'], rate: 1.2, back: true, kind: 'write' },
  ],
})

// The "which style where" picture, reused by the last two steps.
const landscape = (): Scene => ({
  entities: {
    web: { kind: 'browser', ...at(-17, -17), label: 'Web app', tags: [{ text: 'GraphQL', tone: 'violet' }] },
    phone: phone({ sub: 'iOS + Android', tags: [{ text: 'GraphQL', tone: 'violet' }] }),
    partner: { kind: 'server', ...at(-17, 17), label: 'Partner system', sub: 'another company', tags: [{ text: 'REST', tone: 'blue' }] },
    api: api('GraphQL + public REST', { load: 0.4 }),
    recs: recs(),
    db: db(),
  },
  links: {
    wa: { from: 'web', to: 'api' },
    pa: { from: 'phone', to: 'api' },
    xa: { from: 'partner', to: 'api', label: 'REST' },
    ar: { from: 'api', to: 'recs', label: 'gRPC' },
    ad: { from: 'api', to: 'db' },
  },
  flows: [
    { route: ['wa', 'ar'], rate: 1, back: true },
    { route: ['pa', 'ad'], rate: 1.2, back: true },
    { route: ['xa'], rate: 0.6, back: true },
  ],
})

export const story: Story = {
  id: 'rest-rpc-graphql',
  part: 'communication',
  title: 'REST, RPC & GraphQL',
  summary: 'Three styles of asking a server for something, and what each costs a mobile screen.',
  minutes: 11,
  level: 'beginner',
  metrics: [
    { id: 'trips', label: 'Round trips per screen', unit: 'none', good: 'low' },
    { id: 'bytes', label: 'Payload', unit: 'bytes', good: 'low' },
    { id: 'load', label: 'Screen load', unit: 'ms', good: 'low' },
    { id: 'lookups', label: 'DB lookups', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'database query' },
    { kind: 'slow', label: 'round trip on 4G' },
    { kind: 'heavy', label: 'bloated payload' },
    { kind: 'retry', label: 'retried request' },
    'fail',
  ],
  goals: [
    { text: 'What an API contract is and why it is a promise', step: 0 },
    { text: 'REST resources, verbs and status codes', step: 1 },
    { text: 'Over-fetching, under-fetching and round trips on mobile', step: 2 },
    { text: 'GraphQL: exact fields, and the cost of flexible queries', step: 3 },
    { text: 'gRPC and protobuf contracts between internal services', step: 5 },
    { text: 'Cursor pagination and evolving an API without breaking clients', step: 6 },
    { text: 'Idempotency keys make retried writes safe on flaky networks', step: 8 },
  ],
  steps: [
    {
      short: 'Contract',
      chapter: 'setup',
      title: 'An app and an API agree on a contract',
      body: [
        'Our podcast app shows a show page: the show, its latest episodes and the host. The app cannot read the database. It asks our Go API, and the API answers.',
        'For that to work both sides agree on a **contract**: which addresses exist, what to send, what comes back and what each error means. Every app version in every pocket is written against it.',
      ],
      callout: { kind: 'insight', text: 'An API is a promise to code you do not control. Most of API design is keeping that promise while the system changes.' },
      metrics: { trips: 1, bytes: 2000, load: 350, lookups: 1 },
      scene: simple('REST + JSON'),
    },
    {
      short: 'REST',
      chapter: 'technique',
      title: 'REST: nouns in the path, verbs in the method',
      body: [
        'REST models the system as **resources** with addresses: `/shows/42`, `/shows/42/episodes`. The HTTP method says what to do: `GET` reads, `POST` creates, `PUT` or `PATCH` updates, `DELETE` removes.',
        'The status code says how it went: `200 OK`, `201 Created`, `400 Bad Request`, `404 Not Found`, `429 Too Many Requests`, `503 Service Unavailable`. Anyone who knows HTTP can guess how a REST API behaves, and `GET` responses can be cached by browsers and CDNs.',
      ],
      callout: { kind: 'tip', text: '`GET`, `PUT` and `DELETE` are defined as **idempotent**: repeating them leaves the same result. `POST` is not, which is why payment APIs add idempotency keys.' },
      changes: ['~ Show page reads GET /shows/42', '+ Status codes carry the outcome'],
      metrics: { trips: 1, bytes: 2400, load: 350, lookups: 1 },
      scene: simple('REST + JSON', 'GET /shows/42'),
      go: {
        code: `mux := http.NewServeMux()
mux.HandleFunc("GET /shows/{id}", func(w http.ResponseWriter, r *http.Request) {
	show, err := store.Show(r.Context(), r.PathValue("id"))
	if errors.Is(err, ErrNotFound) {
		http.Error(w, "no such show", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(show)
})
mux.HandleFunc("POST /shows/{id}/follows", followShow) // replies 201 Created`,
        caption: 'Since Go 1.22 the standard `ServeMux` matches the method and path pattern, and `r.PathValue` reads the `{id}` segment. No router library needed for a REST API.',
        lesson: 'l3-routing-patterns',
      },
    },
    {
      short: 'Chatty',
      chapter: 'problem',
      title: 'Too many trips, too many bytes',
      predict: {
        question: 'The screen needs three calls, and each needs an id from the one before. At 300 ms per round trip, how long before the screen can draw?',
        hint: 'Sequential calls add up; they cannot overlap.',
      },
      body: [
        'To draw one screen the app calls `/shows/42`, reads the host id, then calls `/hosts/7` and `/shows/42/episodes`. That is **under-fetching**: no single endpoint has what the screen needs, so it pays several round trips, each about 300 ms on a phone network.',
        'And each answer carries far more than the screen shows. The episodes endpoint returns full descriptions and transcripts when the screen only lists titles. That is **over-fetching**: 186 kB downloaded to show a few lines.',
      ],
      callout: { kind: 'warn', text: 'Latency adds up per sequential round trip, and slow networks are exactly where mobile users are.' },
      changes: ['+ 3 sequential requests per screen', '~ Payload 2 kB → 186 kB', '~ Screen load 350 ms → 1.4 s'],
      metrics: { trips: 3, bytes: 186000, load: 1400, lookups: 3 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: '3 round trips', tone: 'amber', icon: 'clock' }] }),
          api: api('REST + JSON', { tags: [{ text: 'full objects', tone: 'amber', icon: 'layers' }] }),
          db: db(),
        },
        links: baseLinks(),
        flows: [
          { route: ['pa'], rate: 1.5, pattern: ['slow', 'slow', 'heavy'], back: true, speed: 0.6 },
          { route: ['ad'], rate: 1.5, back: true, kind: 'write' },
        ],
      },
    },
    {
      short: 'GraphQL',
      chapter: 'technique',
      title: 'GraphQL: the client says exactly what it needs',
      body: [
        'With **GraphQL** the server publishes a typed schema of everything it can return, and the client sends one query naming the exact fields: the show title, the host name, the titles of five episodes. One request, one answer, shaped like the screen.',
        'This shines when many clients need slightly different data: the phone, the web app and a TV app each ask for their own fields from the same endpoint, without the backend team adding an endpoint per screen.',
      ],
      callout: { kind: 'tip', text: 'The REST fixes for the same pain are a screen-specific endpoint (a *backend for frontend*) or sparse fields such as `?fields=title,host`.' },
      changes: ['~ One POST /graphql per screen', '~ Payload 186 kB → 7 kB', '~ Screen load 1.4 s → 420 ms'],
      metrics: { trips: 1, bytes: 7000, load: 420, lookups: 3 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: '1 query', tone: 'green', icon: 'check' }] }),
          api: api('GraphQL', { tags: [{ text: 'POST /graphql', icon: 'network' }] }),
          db: db(),
        },
        links: baseLinks({ pa: { label: 'query + exact fields' } }),
        flows: [
          { route: ['pa'], rate: 0.8, back: true },
          { route: ['ad'], rate: 2.4, back: true, kind: 'write' },
        ],
      },
    },
    {
      short: 'Query cost',
      chapter: 'tradeoff',
      title: 'Flexible queries can be expensive',
      predict: {
        question: 'A client asks for 20 shows, each with 20 episodes, each with its guests. If every resolver loads its own children one by one, roughly how many database lookups is that?',
        hint: 'Multiply down the levels of nesting.',
      },
      body: [
        'The same freedom lets a client nest deeply: shows, their episodes, each episode\'s guests, each guest\'s other shows. If every resolver loads its own children, one request fans out into thousands of database lookups (the **N+1 problem**).',
        'Production GraphQL batches lookups per request (a *dataloader*), rejects queries over a depth or cost budget, and often accepts only **persisted queries**: pre-approved query hashes from your own apps. Caching is harder too, because every request is a `POST` to one URL.',
      ],
      callout: { kind: 'warn', text: 'With REST the server decides what each endpoint costs. With GraphQL the client does, so the server must put limits on it.' },
      changes: ['+ One deeply nested query', '~ DB lookups 3 → 2,400', '~ Database CPU 25% → 97%'],
      metrics: { trips: 1, bytes: 9000, load: 2600, lookups: 2400 },
      scene: {
        entities: {
          phone: phone({ label: 'Some client' }),
          api: api('GraphQL', { load: 0.7, tags: [{ text: 'depth 6', tone: 'amber', icon: 'layers' }] }),
          db: db({ load: 0.97, state: 'hot', tags: [{ text: '2,400 lookups', tone: 'red', icon: 'alert' }] }),
        },
        links: baseLinks(),
        flows: [
          { route: ['pa'], rate: 0.5, back: true, speed: 0.5 },
          { route: ['ad'], rate: 6, kind: 'write' },
        ],
      },
    },
    {
      short: 'gRPC',
      chapter: 'technique',
      title: 'Inside the data center: RPC with gRPC',
      body: [
        'The API now asks a separate recommendations service for "shows like this one". Between our own services we do not need browser-friendly URLs. **RPC** makes a remote call look like a function call: `ForShow(ctx, req)`.',
        '**gRPC** is the common choice. The contract is a `.proto` file, for example `message ForShowRequest { int64 show_id = 1; int32 limit = 2; }`, and a code generator turns it into typed Go client and server code. Messages travel as compact binary protobuf over HTTP/2, and calls can stream in either direction.',
        'Browsers cannot speak gRPC directly (they need gRPC-Web and a proxy), so it mostly stays inside your network.',
      ],
      changes: ['+ Recommendations service', '+ gRPC call with a protobuf contract', '~ Typed client generated from .proto'],
      metrics: { trips: 1, bytes: 7000, load: 430, lookups: 3 },
      scene: {
        entities: { phone: phone(), api: api('GraphQL'), recs: recs({ state: 'new' }), db: db() },
        links: { ...baseLinks(), ar: { from: 'api', to: 'recs', label: 'gRPC · protobuf' } },
        flows: [
          { route: ['pa'], rate: 0.8, back: true },
          { route: ['ar'], rate: 2.5, back: true, speed: 1.6 },
          { route: ['ad'], rate: 1.5, back: true, kind: 'write' },
        ],
      },
      go: {
        code: `conn, err := grpc.NewClient("recs:50051",
	grpc.WithTransportCredentials(insecure.NewCredentials()))
if err != nil {
	return err
}
defer conn.Close()

recs := recspb.NewRecommendationsClient(conn) // generated from recs.proto

ctx, cancel := context.WithTimeout(ctx, 200*time.Millisecond)
defer cancel()
resp, err := recs.ForShow(ctx, &recspb.ForShowRequest{ShowId: 42, Limit: 5})
if err != nil {
	return err // a gRPC status: DeadlineExceeded, Unavailable...
}
for _, s := range resp.GetShows() {
	fmt.Println(s.GetTitle())
}`,
        caption: 'The generated client gives typed methods and messages, and the `context` deadline travels with the call to the server. `insecure` credentials keep the example short; real services use TLS.',
        lesson: 'l7-grpc-basics',
      },
    },
    {
      short: 'Pagination',
      chapter: 'case',
      title: 'Case: a show with 2 million followers',
      predict: {
        question: 'Why does `?offset=40000&limit=20` get slower the deeper someone scrolls, even with an index?',
      },
      body: [
        'A big show\'s follower list has 2 million rows. Returning it in one response is out of the question, so we page it. The obvious way, `?offset=40000&limit=20`, makes the database read and throw away 40,000 rows to return 20, and it skips or repeats rows when followers join mid-scroll.',
        '**Cursor** (keyset) pagination returns an opaque cursor with each page, for example `?after=9f3c&limit=20`. The server turns it into "rows after this id", which an index finds directly. Page 1 and page 100,000 cost the same.',
      ],
      callout: { kind: 'tip', text: 'Every list endpoint needs a maximum page size, whatever the style. GraphQL connections use the same cursor idea.' },
      changes: ['~ OFFSET pages → cursor pages', '~ Page cost flat at any depth'],
      metrics: { trips: 1, bytes: 5000, load: 380, lookups: 1 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: 'page 2,001', icon: 'list' }] }),
          api: api('cursor pages', { tags: [{ text: 'after=9f3c&limit=20', icon: 'key' }] }),
          db: db({ tags: [{ text: '2M followers', icon: 'database' }] }),
        },
        links: baseLinks(),
        flows: [
          { route: ['pa'], rate: 1.2, back: true },
          { route: ['ad'], rate: 1.2, back: true, kind: 'write' },
        ],
      },
      go: {
        code: `// Keyset pagination: the 20 followers after the last one seen.
rows, err := db.QueryContext(ctx, \`
	SELECT id, name FROM followers
	WHERE show_id = $1 AND id > $2
	ORDER BY id
	LIMIT 20\`, showID, afterID)
if err != nil {
	return nil, err
}
defer rows.Close()`,
        caption: 'With an index on `(show_id, id)` this is a short index range scan at any depth. The API encodes the last `id` into the cursor it hands back.',
        lesson: 'l5-rest-conventions',
      },
    },
    {
      short: 'Rename',
      chapter: 'case',
      title: 'Case: renaming one field crashes old apps',
      body: [
        'A tidy-up renames `title` to `name` in the show response. The new app is fine. But many people never update, and app version 2.1 still reads `title`, gets nothing and crashes on launch.',
        'The rule for any public contract: **add, do not change**. Add `name` next to `title`, keep both, measure who still reads the old one, and remove it only when they are gone. Breaking changes get a new version, such as `/v2/` in REST, a new message or service in protobuf, or a deprecated field in GraphQL.',
      ],
      callout: { kind: 'warn', text: 'In protobuf the field **number** is the contract on the wire. Never reuse or change a number; mark removed ones `reserved`.' },
      changes: ['~ Field title renamed to name', '− App v2.1 crashes on launch'],
      metrics: { trips: 1, bytes: 7000, load: 420, lookups: 3 },
      scene: {
        entities: {
          old: { kind: 'phone', ...at(-17, -17), label: 'App v2.1', sub: 'reads "title"', state: 'down', tags: [{ text: 'crashed', tone: 'red', icon: 'alert' }] },
          phone: phone({ label: 'App v3.0', sub: 'reads "name"' }),
          api: api('GraphQL', { tags: [{ text: 'title → name', tone: 'amber', icon: 'refresh' }] }),
          db: db(),
        },
        links: { ...baseLinks(), oa: { from: 'old', to: 'api', fail: 1 } },
        flows: [
          { route: ['pa'], rate: 1, back: true },
          { route: ['oa'], rate: 0.8, kind: 'fail' },
          { route: ['ad'], rate: 1, back: true, kind: 'write' },
        ],
      },
    },
    {
      short: 'Retry safe',
      chapter: 'case',
      title: 'Case: one tap, two charges',
      predict: {
        question: 'The app sends `POST /subscriptions`. The server charges the card, but the reply is lost in a tunnel and the app retries. What happens without extra protection?',
        hint: 'POST is not idempotent.',
      },
      body: [
        'A listener taps **Go premium** on a train. The server charges the card and saves the subscription, then the 4G connection drops before the `201 Created` arrives. The app sees a timeout, retries, and the listener is charged twice.',
        'The client cannot tell "the request never arrived" from "it worked but the answer was lost". So the app generates an **idempotency key** (a random id per user action) and sends it as a header. The server stores the key with the result in the same transaction as the write; a repeat with the same key returns the stored result instead of charging again.',
        'Keys need an owner (scope them per user), an expiry (a day is common) and a rule for a repeat that arrives while the first is still running (answer `409 Conflict` and let the client retry later).',
      ],
      callout: { kind: 'insight', text: 'On any network, retries are certain. Design every write so that receiving it twice is harmless, then retries become a free reliability feature.' },
      changes: ['+ Idempotency-Key header on POST', '+ Keys stored with the result', '~ Duplicate charges 0.3% → 0%'],
      metrics: { trips: 2, bytes: 2000, load: 900, lookups: 2 },
      scene: {
        entities: {
          phone: phone({ label: 'App v3.0', tags: [{ text: 'key 7c1e…', icon: 'key' }] }),
          api: api('REST + JSON', { tags: [{ text: 'seen 7c1e: replay', tone: 'green', icon: 'replay' }] }),
          db: db({ sub: 'subscriptions + keys' }),
          pay: { kind: 'service', ...at(15, -12), label: 'payments', sub: 'card provider', tags: [{ text: 'charged once', tone: 'green', icon: 'check' }] },
        },
        links: { ...baseLinks({ pa: { label: 'POST + Idempotency-Key', fail: 0.3 } }), ap: { from: 'api', to: 'pay' } },
        flows: [
          { route: ['pa'], rate: 1, pattern: ['req', 'retry'], back: true },
          { route: ['ap'], rate: 0.5, back: true },
          { route: ['ad'], rate: 1, back: true, kind: 'write' },
        ],
      },
    },
    {
      short: 'Which where',
      chapter: 'insight',
      title: 'Which style, where?',
      body: [
        'Most real systems use all three. **REST** for public and partner APIs: everyone knows HTTP, and `GET` caching is free. **GraphQL** for our own apps when many screens need different shapes of the same data. **gRPC** between internal services, where typed contracts, speed and streaming matter and no browser is involved.',
        'The style matters less than the discipline: a written contract, sensible errors, paginated lists and changes that never break existing clients.',
        'Whatever the style, a production API also needs: authentication on every call (tokens from users at the edge, mutual TLS or signed service tokens inside), a timeout on every outgoing call, rate limits per caller, one error format with a stable machine-readable code, and a request id in every log line. Keep the contract in a file (an OpenAPI spec, the `.proto`, the GraphQL schema) and check changes to it in CI.',
      ],
      changes: ['+ Web app and partner system', '~ GraphQL for own apps, REST for partners', '~ gRPC stays internal'],
      metrics: { trips: 1, bytes: 7000, load: 420, lookups: 3 },
      scene: landscape(),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'REST names resources and uses HTTP verbs and status codes. Fixed endpoints can under-fetch (many round trips) or over-fetch (wasted bytes). GraphQL lets the client pick fields but needs cost limits. gRPC gives internal services typed protobuf contracts over HTTP/2. Whatever the style, paginate with cursors, make writes safe to retry with idempotency keys, and evolve by adding, never renaming.',
        'All of these make the caller wait for an answer. For work nobody should wait on, see the next story: **Message Queues**.',
      ],
      metrics: { trips: 1, bytes: 7000, load: 420, lookups: 3 },
      scene: landscape(),
    },
  ],
  lessons: ['b2-arch-api-design', 'l5-rest-resources', 'l5-rest-conventions', 'l7-grpc-basics', 'l7-protobuf-evolution', 'b2-api-versioning-evolution'],
  goTakeaway:
    'In Go, a REST API is the standard `net/http` server: method-and-path patterns on `http.ServeMux`, `r.PathValue` for path segments, `encoding/json` for bodies and explicit status codes. gRPC services are written against code generated from `.proto` files with `protoc-gen-go` and `protoc-gen-go-grpc`: you implement a Go interface on the server and call typed methods on the client, passing a `context.Context` whose deadline crosses the wire. Keep contracts additive: new struct fields with `json` tags, new protobuf fields with fresh numbers.',
  thinking: {
    model: 'An API is a long-lived promise to code you cannot update. Pick the style by who calls it and over what network, then spend your effort on the parts that outlive the style: the shape of the contract, how it fails, and how it changes.',
    questions: [
      'Who calls this: our own app, a partner, or another internal service?',
      'What network is between us, and how many sequential round trips does one screen need?',
      'Who controls the cost of a request: the server (fixed endpoints) or the client (flexible queries)?',
      'What happens if this request arrives twice?',
      'How will we change this contract in a year without breaking callers we cannot update?',
    ],
    approach: [
      'Follow one screen or one job end to end and count round trips and bytes.',
      'Choose the style per boundary: public and partner REST, own-app GraphQL or a screen endpoint, internal gRPC.',
      'Write the contract down first (spec, schema or .proto), including error codes and page limits.',
      'Mark every write as idempotent by design or protected by an idempotency key.',
      'Plan evolution: additive changes only, measure use of old fields, version only for true breaks.',
    ],
    rulesOfThumb: [
      'Every list endpoint is paginated with a cursor and a maximum page size.',
      'Every outgoing call has a deadline; in Go that is a `context` with a timeout.',
      'Add fields freely; never rename, retype or reuse them. In protobuf, never reuse a field number.',
      'GraphQL without depth or cost limits is an open door; persisted queries close it for your own apps.',
    ],
    misconceptions: [
      { myth: 'GraphQL is always faster than REST.', reality: 'It cuts round trips and bytes for varied screens, but a careless query can cost far more than any REST endpoint, and HTTP caching gets harder.' },
      { myth: 'A timeout means the request failed.', reality: 'It means you do not know. The server may have finished the work; only an idempotent design makes a retry safe.' },
    ],
    models: ['boundaries-and-contracts', 'assume-it-happens-twice', 'follow-one-request'],
  },
  modelNote: 'A conceptual model: payload sizes, latencies and lookup counts are illustrative, round trips are slowed down so you can follow them, and the GraphQL server is drawn inside the same Go API for simplicity.',
}
