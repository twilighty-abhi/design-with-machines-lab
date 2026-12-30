import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Over = Record<string, Partial<SceneEntity>>

const base: Record<string, SceneEntity> = {
  phone: { kind: 'phone', x: -9, y: -5, label: 'Mobile app', sub: 'v3 to v6 installed' },
  web: { kind: 'browser', x: -9, y: 1, label: 'Web app', sub: 'deploys daily' },
  billing: { kind: 'service', x: -9, y: 7, label: 'billing-svc', sub: 'another team' },
  gw: { kind: 'gateway', x: -2, y: 1, label: 'API gateway' },
  api: { kind: 'server', x: 5, y: 1, label: 'orders-api', sub: 'Go service', go: 'http.Server', load: 0.4 },
  db: { kind: 'db', x: 11, y: 1, label: 'orders db' },
  mon: { kind: 'monitor', x: 5, y: -6, label: 'Usage by client', sub: 'per field, per version' },
  ci: { kind: 'ci', x: 5, y: 8, label: 'Provider CI', sub: 'runs consumer contracts' },
}

const allLinks: Record<string, SceneLink> = {
  pg: { from: 'phone', to: 'gw' },
  wg: { from: 'web', to: 'gw' },
  bg: { from: 'billing', to: 'gw' },
  ga: { from: 'gw', to: 'api' },
  ad: { from: 'api', to: 'db' },
  am: { from: 'api', to: 'mon', style: 'dashed' },
  ca: { from: 'ci', to: 'api', style: 'dashed' },
}

const core = ['phone', 'web', 'billing', 'gw', 'api', 'db']
const coreLinks = ['pg', 'wg', 'bg', 'ga', 'ad']

const ents = (ids: string[], over: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...over[id] }]))
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...over[id] }]))

const traffic = (rate = 1) => [
  { route: ['pg', 'ga'], rate, back: true },
  { route: ['wg', 'ga'], rate, back: true },
  { route: ['bg', 'ga'], rate: rate * 0.7, back: true },
]

const healthy = (over: Over = {}, extraIds: string[] = [], extraLinks: string[] = []): Scene => ({
  entities: ents([...core, ...extraIds], over),
  links: links([...coreLinks, ...extraLinks]),
  flows: traffic(),
})

export const story: Story = {
  id: 'api-evolution',
  part: 'engineering',
  title: 'Evolving an API',
  summary: 'Change an API that other teams and old app versions depend on: compatible changes, versions, deprecation and contract tests.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'errors', label: 'Client errors', unit: 'pct', good: 'low' },
    { id: 'broken', label: 'Broken consumers', unit: 'count', good: 'low' },
    { id: 'v1', label: 'Traffic on v1', unit: 'pct', good: 'low' },
    { id: 'versions', label: 'Versions live', unit: 'none' },
  ],
  legend: ['req', 'res', { kind: 'fail', label: 'broken response' }, { kind: 'msg', label: 'usage event' }, { kind: 'ping', label: 'contract check' }],
  goals: [
    { text: 'Why you can redeploy a server but not its clients', step: 0 },
    { text: 'Which changes are compatible and which break consumers', step: 2 },
    { text: 'Tolerant readers, strict decoding and protobuf field numbers', step: 3 },
    { text: 'Expand and contract a field without a new version', step: 5 },
    { text: 'Versioning strategies, deprecation headers and sunsets', step: 6 },
    { text: 'Consumer-driven contract tests in CI', step: 8 },
  ],
  steps: [
    {
      short: 'Consumers',
      chapter: 'setup',
      title: 'An API is a promise to strangers',
      body: [
        'Our Go `orders-api` has three consumers. The web app ships every day. The `billing-svc` belongs to another team with its own release train. The mobile app is the hard one: people install a version and keep it for months, so versions 3 to 6 all call us at once.',
        'We can redeploy the server in ten minutes. We cannot redeploy a phone in someone\'s pocket. Every change we make must still make sense to the oldest client we support.',
      ],
      callout: { kind: 'insight', text: 'The server is the only side you control. Design changes from the point of view of the client you cannot update.' },
      metrics: { errors: 0.2, broken: 0, v1: 100, versions: 'v1' },
      scene: healthy({ phone: { tags: [{ text: '4 app versions', icon: 'layers' }] } }),
    },
    {
      short: 'Rename',
      chapter: 'problem',
      title: 'A harmless rename breaks every old phone',
      body: [
        'The team stores money as integer cents now, so they rename the JSON field `total` (a string like "12.50") to `total_cents` (an integer). They update the web app in the same pull request and deploy both together. Tests pass.',
        'Old mobile builds decode the response into a type where `total` is required. The field is gone, decoding fails, and the order screen crashes on every installed app older than today.',
      ],
      callout: { kind: 'warn', text: 'To a consumer, a rename is a delete plus an add. The delete is what breaks them.' },
      changes: ['~ `total` renamed to `total_cents`', '~ Web app updated in the same deploy', '~ Old mobile builds fail to decode'],
      metrics: { errors: 9, broken: 1, v1: 100, versions: 'v1' },
      predict: {
        question: 'The server and the web app deploy together and their tests pass. Which consumer breaks?',
        hint: 'Who could not be updated in the same deploy?',
      },
      scene: {
        entities: ents(core, {
          phone: { state: 'hot', tags: [{ text: 'decode error', tone: 'red', icon: 'alert' }] },
          web: { tags: [{ text: 'updated', tone: 'green', icon: 'check' }] },
          api: { tags: [{ text: 'total_cents', icon: 'hash' }] },
        }),
        links: links(coreLinks, { pg: { fail: 0.6 } }),
        flows: [
          { route: ['pg', 'ga'], rate: 1.2, back: true },
          { route: ['pg'], kind: 'fail', rate: 0.6 },
          { route: ['wg', 'ga'], rate: 1, back: true },
          { route: ['bg', 'ga'], rate: 0.7, back: true },
        ],
      },
    },
    {
      short: 'Compatible?',
      chapter: 'technique',
      title: 'Know which changes are safe',
      body: [
        '**Compatible** (old clients keep working): adding an optional response field, adding an endpoint, adding an optional request parameter with a sensible default, accepting a wider range of input.',
        '**Breaking**: removing or renaming a field, changing its type, making an optional input required, tightening validation, changing a default, changing status codes, adding a value to an enum that clients switch on exhaustively, and the sneakiest one: keeping the shape but changing the *meaning*, like sending cents in a field that used to hold units.',
        'So the fix for our rename is to **add** `total_cents` and keep `total` exactly as it was. Both fields go out in every response. Old apps read `total`, new code reads `total_cents`.',
      ],
      callout: { kind: 'tip', text: 'Write the list down and check every API pull request against it. A reviewer asking "is this additive?" catches most breaks.' },
      changes: ['+ `total_cents` added alongside `total`', '~ `total` restored, unchanged', '~ Errors 9% → 0.2%'],
      metrics: { errors: 0.2, broken: 0, v1: 100, versions: 'v1' },
      scene: healthy({ api: { tags: [{ text: 'total + total_cents', tone: 'green', icon: 'check' }] } }),
    },
    {
      short: 'Tolerant reader',
      chapter: 'technique',
      title: 'Tolerant readers, strict edges',
      body: [
        'Adding a field is only safe if readers ignore fields they do not know. That is the **tolerant reader** rule: read the fields you need, ignore the rest, and treat an unknown enum value as "other" instead of crashing. Go\'s `encoding/json` ignores unknown fields by default, which is what a client wants.',
        'A server reading *requests* is different. `DisallowUnknownFields` turns a typo like `"quantiy"` into a clear 400 instead of a silently ignored value. The cost: a newer client cannot send a new field until every server instance understands it, so you deploy the server change first and the client change second.',
      ],
      callout: { kind: 'warn', text: 'Never use strict decoding on responses you consume. The day the provider adds a harmless field, your service breaks.' },
      changes: ['~ Clients ignore unknown fields', '~ Unknown enum values map to "other"', '~ Server rejects unknown request fields'],
      metrics: { errors: 0.2, broken: 0, v1: 100, versions: 'v1' },
      predict: {
        question: 'The server adds a new `discount` field to every order response. Which kind of client breaks?',
        hint: 'Think about how each client decodes.',
      },
      scene: healthy({
        phone: { tags: [{ text: 'ignores unknown', tone: 'green', icon: 'filter' }] },
        billing: { tags: [{ text: 'ignores unknown', tone: 'green', icon: 'filter' }] },
        api: { tags: [{ text: 'strict on requests', icon: 'shield' }] },
      }),
      go: {
        code: `// Server: strict on requests, so a typo fails loudly.
dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
dec.DisallowUnknownFields()
var req CreateOrder
if err := dec.Decode(&req); err != nil {
	http.Error(w, "bad request: "+err.Error(), http.StatusBadRequest)
	return
}

// Client: tolerant on responses, so new fields never break it.
var o Order
if err := json.NewDecoder(resp.Body).Decode(&o); err != nil {
	return fmt.Errorf("decode order: %w", err)
}`,
        caption: 'The same package, two policies. Strict decoding protects the server\'s own input; default (tolerant) decoding protects a client from a provider\'s additive changes.',
        lesson: 'l5-request-json',
      },
    },
    {
      short: 'Field numbers',
      chapter: 'technique',
      title: 'Protobuf: names are free, numbers are forever',
      body: [
        '`billing-svc` would rather call us over gRPC. Protobuf puts **field numbers** on the wire, not names. Renaming a field is wire-safe (though it still breaks code that uses the generated names and the JSON mapping). Changing a field\'s number or type is not.',
        'The classic disaster: delete field 4, later add a new field and give it number 4. Old binaries still send the old meaning in slot 4 and new ones read it as the new field. When you delete a field, mark its number and name `reserved` so nobody can reuse them.',
      ],
      callout: { kind: 'tip', text: 'Run a schema breaking-change check in CI (for example `buf breaking`, or an OpenAPI diff for REST) so the rules are enforced by a machine, not by memory.' },
      changes: ['+ gRPC endpoint for billing-svc', '+ Deleted field numbers marked `reserved`', '+ Breaking-change check on every schema PR'],
      metrics: { errors: 0.2, broken: 0, v1: 100, versions: 'v1' },
      scene: {
        entities: ents(core, {
          billing: { sub: 'gRPC client', tags: [{ text: 'protobuf', icon: 'file' }] },
          api: { tags: [{ text: 'field 4: reserved', icon: 'lock' }] },
        }),
        links: links(coreLinks, { bg: { label: 'gRPC' } }),
        flows: traffic(),
      },
    },
    {
      short: 'Expand-contract',
      chapter: 'technique',
      title: 'Expand, migrate, contract',
      body: [
        'Now we really want `total` gone. Do it in three phases. **Expand**: serve both fields (done). **Migrate**: move every consumer to `total_cents`, and *measure* it: log which client version reads the old field, or count requests from app versions that predate the new one. **Contract**: remove `total` only when that number is zero, or as close to zero as you agreed.',
        'It is the same pattern as a zero-downtime database migration. Each phase is safe on its own, so you can pause or roll back between them.',
      ],
      callout: { kind: 'insight', text: 'You cannot finish a migration you cannot measure. Usage per client is what turns "probably nobody uses it" into a decision.' },
      changes: ['+ Usage events per client and field', '~ Old field readers 100% → 12%', '~ Removal waits for the number to hit zero'],
      metrics: { errors: 0.2, broken: 0, v1: 100, versions: 'v1' },
      scene: {
        entities: ents([...core, 'mon'], {
          api: { tags: [{ text: 'expand: both fields', icon: 'split' }] },
          mon: { state: 'new', tags: [{ text: 'old field: 12%', tone: 'amber', icon: 'trend' }] },
        }),
        links: links([...coreLinks, 'am']),
        flows: [...traffic(), { route: ['am'], kind: 'msg', rate: 0.8 }],
      },
    },
    {
      short: 'Versions',
      chapter: 'solution',
      title: 'When you must break: a new version',
      body: [
        'Some changes cannot be additive: a new resource model, a new auth scheme, different pagination. Then you publish a **version** and run both. Common strategies: **URL path** (`/v2/orders`), visible and easy to route, cache and log; **header or media type**, which keeps URLs stable but hides the version from logs and browsers; **dated versions pinned per API key**, used by some large public APIs so each account upgrades on its own schedule. GraphQL APIs usually skip versions and evolve **per field**: add the new field, mark the old one deprecated.',
        'Keep one service and one database. Only the edge differs: v1 and v2 handlers call the same domain code and map the result into their own shape.',
      ],
      callout: { kind: 'warn', text: 'Every live version is code to test, document, secure and run. Version for a real break, not for every change.' },
      changes: ['+ `/v2/orders` beside `/v1/orders`', '~ One service, two response shapes', '~ Web app moves to v2'],
      metrics: { errors: 0.2, broken: 0, v1: 64, versions: 'v1 + v2' },
      scene: healthy({
        web: { tags: [{ text: 'v2', tone: 'blue' }] },
        phone: { tags: [{ text: 'v1 (old) + v2 (new)', icon: 'layers' }] },
        gw: { tags: [{ text: '/v1 and /v2', icon: 'split' }] },
        api: { tags: [{ text: 'one domain layer', icon: 'layers' }] },
      }),
      go: {
        code: `func (h *Handlers) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/orders/{id}", h.getOrder(toV1))
	mux.HandleFunc("GET /v2/orders/{id}", h.getOrder(toV2))
}

// One service call; only the response shape differs per version.
func (h *Handlers) getOrder(shape func(Order) any) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		o, err := h.svc.Order(r.Context(), r.PathValue("id"))
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, shape(o))
	}
}`,
        caption: 'Versions live at the edge. `toV1` and `toV2` map one domain `Order` into each public shape, so a bug fix in the service reaches both versions at once.',
        lesson: 'l5-rest-conventions',
      },
    },
    {
      short: 'Deprecate',
      chapter: 'technique',
      title: 'Deprecate loudly, sunset on a date',
      body: [
        'Deprecation is communication, in many channels. Announce v1\'s end date in the changelog and docs, email the owners of the API keys still calling it, and say it in every response: a `Deprecation` header (when it was deprecated), a `Sunset` header (when it will stop working, RFC 8594) and a link to the migration guide.',
        'Track v1 calls per consumer on a dashboard and talk to the stragglers. Close to the date, some teams run short planned **brownouts**, failing v1 for a few minutes to flush out callers nobody knew about, before switching it off for good.',
      ],
      callout: { kind: 'tip', text: 'For mobile, ship a minimum-supported-version check in the very first release, so the server can ask very old builds to update instead of serving them a broken screen.' },
      changes: ['+ Deprecation and Sunset headers on v1', '+ Owners of remaining callers contacted', '~ v1 traffic 64% → 15%'],
      metrics: { errors: 0.2, broken: 0, v1: 15, versions: 'v1 + v2' },
      scene: {
        entities: ents([...core, 'mon'], {
          gw: { tags: [{ text: 'v1: Sunset set', tone: 'amber', icon: 'clock' }] },
          mon: { tags: [{ text: 'v1 calls: 15%', tone: 'amber', icon: 'trend' }] },
          phone: { tags: [{ text: 'min version check', icon: 'flag' }] },
        }),
        links: links([...coreLinks, 'am']),
        flows: [...traffic(), { route: ['am'], kind: 'msg', rate: 0.6 }],
      },
      go: {
        code: `func deprecated(deprecatedAt, sunset time.Time, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Deprecation", "@"+strconv.FormatInt(deprecatedAt.Unix(), 10))
		h.Set("Sunset", sunset.UTC().Format(http.TimeFormat))
		h.Set("Link", \`</docs/orders-v2>; rel="deprecation"\`)
		slog.InfoContext(r.Context(), "deprecated call",
			"route", r.Pattern,
			"client", r.Header.Get("X-Client-Version"))
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'Wrap every v1 route: the headers tell machines and humans the dates, and the log line feeds the per-client dashboard that decides when v1 can go.',
        lesson: 'l5-middleware-essentials',
      },
    },
    {
      short: 'Contracts',
      chapter: 'technique',
      title: 'Let consumers write tests for you',
      body: [
        'Our own tests only check what *we* think we promised. **Consumer-driven contract tests** check what consumers actually rely on. Each consumer records its expectations: "GET /v2/orders/{id} returns 200 with `id`, `status` and `total_cents` as an integer". The provider\'s CI replays every consumer\'s contract against the new build and blocks the deploy if one fails.',
        'Tools such as Pact automate the recording and sharing. The idea also works by hand: a shared folder of example requests and expected fields, owned by the consumers, run as table tests in the provider\'s repo.',
      ],
      callout: { kind: 'insight', text: 'A contract test fails in the provider\'s pull request, hours before any consumer could have noticed in production.' },
      changes: ['+ Contracts from all three consumers', '+ Provider CI replays them on every build', '~ A breaking PR is blocked before merge'],
      metrics: { errors: 0.2, broken: 0, v1: 15, versions: 'v1 + v2' },
      predict: {
        question: 'A provider change passes all of the provider\'s own tests. What can still catch that it breaks billing-svc?',
      },
      scene: {
        entities: ents([...core, 'ci'], {
          ci: { state: 'new', tags: [{ text: 'billing contract ✕', tone: 'red', icon: 'ban' }, { text: 'deploy blocked', tone: 'amber' }] },
          billing: { tags: [{ text: 'publishes contract', icon: 'file' }] },
        }),
        links: links([...coreLinks, 'ca'], { ca: { fail: 0.3 } }),
        flows: [...traffic(), { route: ['ca'], kind: 'ping', bounce: true, rate: 0.8 }],
      },
    },
    {
      short: 'Old phones',
      chapter: 'case',
      title: 'Case: a new status value meets a two-year-old app',
      body: [
        'Finance adds a new order status, `partially_refunded`. The web app shows it fine. But 4% of mobile users run a build that switches over statuses with no default branch, and the screen crashes for exactly the orders support cares most about.',
        'The fix comes in layers. Today: the server reads the app version header and maps the new value to the nearest old one (`refunded`) for builds that predate it. This release: the app treats unknown statuses as "other". Next time: adding an enum value is reviewed as a possibly breaking change, and old builds below the minimum version are asked to update.',
      ],
      callout: { kind: 'warn', text: 'Adding an enum value looks additive but is breaking for any client that switches on it exhaustively.' },
      changes: ['~ New enum value mapped down for old builds', '+ Unknown statuses shown as "other"', '+ Enum additions reviewed as risky'],
      metrics: { errors: 0.3, broken: 0, v1: 6, versions: 'v1 + v2' },
      scene: healthy({
        phone: { tags: [{ text: 'old build: mapped down', tone: 'amber', icon: 'undo' }] },
        api: { tags: [{ text: 'per-version mapping', icon: 'split' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Prefer additive changes, read tolerantly, and treat renames, type changes, new enum values and meaning changes as breaks. Evolve fields with expand, migrate, contract, and measure usage per client before removing anything. When a real break is unavoidable, add a version at the edge over one domain layer, deprecate it with headers and a sunset date, and let consumer contracts guard the promise in CI.',
        'The shapes those promises take (resources, RPCs, graphs) are the subject of **REST, RPC & GraphQL**.',
      ],
      metrics: { errors: 0.2, broken: 0, v1: 0, versions: 'v2' },
      scene: healthy({ api: { tags: [{ text: 'v2 only', tone: 'green', icon: 'check' }] }, phone: { tags: [{ text: 'min version enforced', icon: 'flag' }] } }, ['mon', 'ci'], ['am', 'ca']),
    },
  ],
  lessons: ['b2-api-versioning-evolution', 'l7-protobuf-evolution', 'l5-rest-conventions', 'l5-request-json', 'b2-arch-api-design', 'l7-packages-evolution'],
  goTakeaway:
    'In Go, API compatibility lives in a few concrete places. `encoding/json` ignores unknown fields by default, which is right for clients; call `DisallowUnknownFields` only on a server\'s own request decoding. New optional fields are pointer types or `omitempty` so "absent" is distinguishable from zero. Versions belong in the handler layer: register `/v1` and `/v2` routes on one `http.ServeMux` and map one domain type into each public shape. A small middleware adds `Deprecation` and `Sunset` headers and logs per-client usage with `slog`, and contract tests run as table tests with `httptest` in the provider\'s CI.',
  modelNote: 'A conceptual model: consumers, percentages and timings are illustrative, and a real migration of this size usually takes weeks to months, not minutes.',
  thinking: {
    model: 'An API is a promise to code you cannot see and cannot redeploy. Every change is either additive, so old readers still work, or a break that needs a migration with a start, a measured middle and an end.',
    questions: [
      'Who consumes this, and how fast can each of them upgrade?',
      'Is this change purely additive, or does it remove, rename, retype or change the meaning of something?',
      'What does an old client do with the new response, and what does an old server do with a new client\'s request?',
      'How will I know when nobody uses the old shape any more?',
      'Is the cheapest path an additive change, expand and contract, or a new version?',
    ],
    approach: [
      'List consumers by upgrade speed: same repo, other teams, partners, installed apps.',
      'Classify the change against the compatibility rules, treating meaning changes and new enum values as breaking.',
      'Prefer an additive change; otherwise expand by serving the new shape beside the old one.',
      'Measure old-shape usage per client, then deprecate with dates, headers and direct contact.',
      'Contract only when usage is near zero and the sunset date has passed, and keep contract tests to stop regressions.',
    ],
    rulesOfThumb: [
      'Adding is cheap; removing is a project with a schedule.',
      'Be strict about what you send and tolerant about what you read, but validate your own inputs at the edge.',
      'Each live version multiplies testing and operations. Evolve fields first and version only for a real break.',
      'Mobile clients live for years: support a stated oldest version and ship a minimum-version switch from day one.',
    ],
    misconceptions: [
      { myth: 'Renaming a field is a small refactor.', reality: 'To every consumer it is a delete plus an add, and old readers see the field vanish.' },
      { myth: 'Bumping to v2 lets us change anything we like.', reality: 'v1 keeps running until its last consumer leaves, so for a long time you maintain both.' },
    ],
    models: ['boundaries-and-contracts', 'data-outlives-code', 'reversible-decisions'],
  },
}
