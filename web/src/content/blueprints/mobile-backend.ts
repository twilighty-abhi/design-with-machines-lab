import type { Blueprint } from '../../types/blueprint.ts'
import type { EntityKind, Scene, SceneEntity, SceneLink } from '../../types/story.ts'

// Scenes are authored in screen space: sx grows to the right of the screen, sy grows down it.
// `at` turns that into board coordinates (+x draws up-right, +y down-right).
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
type Extra = Partial<SceneEntity>
const ent = (kind: EntityKind, sx: number, sy: number, label: string, sub?: string, extra: Extra = {}): SceneEntity => ({
  kind, ...at(sx, sy), label, ...(sub ? { sub } : {}), ...extra,
})

// --- the parts, in the places they keep across stages -------------------------------
const phones = (x: Extra = {}) => ent('phone', -26, 5, 'The app', 'iOS + Android', x)
const web = (x: Extra = {}) => ent('browser', -26, -10, 'Web app', 'same account', x)
const cdn = (x: Extra = {}) => ent('cdn', -14, -16, 'CDN', 'media + avatars', x)
const media = (x: Extra = {}) => ent('storage', -2, -23, 'Media bucket', 'photos + video', x)
const lb = (x: Extra = {}) => ent('lb', -14, 0, 'Load balancer', 'one address', x)
const gw = (x: Extra = {}) => ent('gateway', -14, 0, 'API gateway', 'sign-in, limits', x)
const bffm = (x: Extra = {}) => ent('service', -2, -8, 'Mobile BFF', 'shapes for phones', { go: 'mobilebff', ...x })
const bffw = (x: Extra = {}) => ent('service', -2, 9, 'Web BFF', 'shapes for the web', { go: 'webbff', ...x })
const api = (sx: number, sy: number, x: Extra = {}) => ent('server', sx, sy, 'API', 'Go, stateless', { go: 'http.Server', ...x })
const api2 = (x: Extra = {}) => ent('server', -2, 9, 'API (copy)', 'Go, stateless', { go: 'http.Server', ...x })
const feed = (x: Extra = {}) => ent('service', 10, 12, 'Feed service', 'own team, own deploys', { go: 'feed.Service', ...x })
const cache = (x: Extra = {}) => ent('cache', 22, -10, 'Cache', 'profiles, feeds', x)
const db = (x: Extra = {}) => ent('db', 22, 4, 'Postgres', 'accounts + content', x)
const rep = (x: Extra = {}) => ent('replica', 22, 22, 'Follower', 'standby', x)
const flags = (x: Extra = {}) => ent('kv', 10, -20, 'Remote config', 'flags, min version', x)
const events = (x: Extra = {}) => ent('stream', 34, -6, 'Event stream', 'taps, views, timings', x)
const wh = (x: Extra = {}) => ent('storage', 34, 8, 'Warehouse', 'analytics', x)
const pq = (x: Extra = {}) => ent('queue', -2, 26, 'Push queue', 'batches to send', { capacity: 8, ...x })
const senders = (x: Extra = {}) => ent('worker', -14, 19, 'Push senders', 'paced', { go: 'sender.Run', ...x })
const apns = (x: Extra = {}) => ent('service', -26, 21, 'APNs / FCM', "Apple's + Google's", x)
const dir = (x: Extra = {}) => ent('kv', -26, 40, 'Global directory', 'user → home region', x)
const eu = (x: Extra = {}) => ent('region', 11, 40, 'Second region', undefined, { w: 18, h: 16, ...x })
const eugw = (x: Extra = {}) => ent('gateway', 2, 40, 'Gateway', 'region 2', x)
const euapi = (x: Extra = {}) => ent('server', 12, 40, 'Services', 'region 2', x)
const eudb = (x: Extra = {}) => ent('shard', 22, 40, 'User shards', 'region 2 users', x)

// --- every wire used in any stage --------------------------------------------------
const L: Record<string, SceneLink> = {
  pa: { from: 'phones', to: 'api' },
  ad: { from: 'api', to: 'db' },
  an: { from: 'api', to: 'apns' },
  np: { from: 'apns', to: 'phones', style: 'dashed', label: 'push' },
  pm: { from: 'phones', to: 'media', label: 'upload in parts', via: [[-15.5, -17]] },
  pc: { from: 'phones', to: 'cdn' },
  cm: { from: 'cdn', to: 'media' },
  pl: { from: 'phones', to: 'lb' },
  la: { from: 'lb', to: 'api' },
  la2: { from: 'lb', to: 'api2' },
  a2d: { from: 'api2', to: 'db' },
  dr: { from: 'db', to: 'rep', style: 'dashed', label: 'replication' },
  aq: { from: 'api', to: 'pq', style: 'dashed' },
  qs: { from: 'pq', to: 'senders' },
  sn: { from: 'senders', to: 'apns' },
  ac: { from: 'api', to: 'cache' },
  a2c: { from: 'api2', to: 'cache' },
  a2r: { from: 'api2', to: 'rep' },
  ae: { from: 'api', to: 'events', style: 'dashed' },
  af: { from: 'api', to: 'flags' },
  ew: { from: 'events', to: 'wh' },
  pg: { from: 'phones', to: 'gw' },
  wg: { from: 'web', to: 'gw' },
  wc: { from: 'web', to: 'cdn' },
  gm: { from: 'gw', to: 'bffm' },
  gw2: { from: 'gw', to: 'bffw' },
  ma: { from: 'bffm', to: 'api' },
  mf: { from: 'bffm', to: 'feed' },
  wf: { from: 'bffw', to: 'feed' },
  fc: { from: 'feed', to: 'cache' },
  fr: { from: 'feed', to: 'rep' },
  fe: { from: 'feed', to: 'events', style: 'dashed' },
  cg: { from: 'cdn', to: 'gw' },
  gd: { from: 'gw', to: 'dir' },
  ce: { from: 'cdn', to: 'eugw' },
  ee: { from: 'eugw', to: 'euapi' },
  ed: { from: 'euapi', to: 'eudb' },
  eg: { from: 'eugw', to: 'dir' },
}
const links = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, L[id]]))
/** Same wires with stage-specific waypoints (board coords) where the default route would cross a part. */
const routed = (ls: Record<string, SceneLink>, via: Record<string, [number, number][]>) =>
  Object.fromEntries(Object.entries(ls).map(([id, l]) => [id, via[id] ? { ...l, via: via[id] } : l]))

// --- stage scenes --------------------------------------------------------------------
const s0: Scene = {
  entities: {
    phones: phones({ tags: [{ text: 'v1.0 only', tone: 'gray', icon: 'flag' }] }),
    api: api(-2, 0, { load: 0.2, tags: [{ text: 'photos on its disk', tone: 'amber', icon: 'alert' }] }),
    db: db({ label: 'Postgres', sub: 'managed, daily backup', load: 0.1 }),
    apns: apns(),
  },
  links: links('pa', 'ad', 'an', 'np'),
  flows: [
    { route: ['pa', 'ad'], rate: 1.2, back: true },
    { route: ['pa'], rate: 0.3, kind: 'heavy', speed: 0.5 },
    { route: ['an', 'np'], rate: 0.3, kind: 'msg' },
  ],
}

const s1: Scene = {
  entities: {
    phones: phones({ tags: [{ text: 'v1.0 – v1.6', tone: 'gray', icon: 'flag' }] }),
    cdn: cdn({ state: 'new', load: 0.3 }),
    media: media({ state: 'new' }),
    api: api(-2, 0, { load: 0.25, tags: [{ text: 'signs upload links', tone: 'green', icon: 'key' }] }),
    db: db({ sub: 'point-in-time backups', load: 0.15 }),
    apns: apns(),
  },
  links: links('pa', 'ad', 'an', 'np', 'pm', 'pc', 'cm'),
  flows: [
    { route: ['pa', 'ad'], rate: 1.6, back: true },
    { route: ['pm'], rate: 0.6, kind: 'heavy', speed: 0.6 },
    { route: ['pc'], rate: 1.8, back: true },
    { route: ['pc', 'cm'], rate: 0.3, kind: 'heavy', speed: 0.7 },
    { route: ['an', 'np'], rate: 0.4, kind: 'msg' },
  ],
}

const s2: Scene = {
  entities: {
    phones: phones({ tags: [{ text: 'backoff + jitter', tone: 'green', icon: 'refresh' }] }),
    cdn: cdn({ load: 0.35 }),
    media: media(),
    lb: lb({ state: 'new' }),
    api: api(-2, -8, { load: 0.55 }),
    api2: api2({ state: 'new', load: 0.55 }),
    db: db({ load: 0.35 }),
    rep: rep({ state: 'new' }),
    pq: pq({ state: 'new', count: 6 }),
    senders: senders({ state: 'new', load: 0.5, tags: [{ text: '500 / s, steady', tone: 'blue', icon: 'timer' }] }),
    apns: apns(),
  },
  links: routed(links('pl', 'la', 'la2', 'ad', 'a2d', 'dr', 'aq', 'qs', 'sn', 'np', 'pm', 'pc', 'cm'), { aq: [[3, 12]] }),
  flows: [
    { route: ['pl', ['la', 'la2']], pick: 'rr', rate: 3, back: true },
    { route: ['ad'], rate: 0.8, kind: 'write' },
    { route: ['dr'], rate: 0.6, kind: 'write' },
    { route: ['aq', 'qs', 'sn', 'np'], rate: 1.2, kind: 'msg' },
    { route: ['pm'], rate: 0.8, kind: 'heavy', speed: 0.6 },
    { route: ['pc'], rate: 2, back: true },
  ],
}

const s3: Scene = {
  entities: {
    phones: phones({ tags: [{ text: 'events batched', tone: 'green', icon: 'layers' }] }),
    cdn: cdn({ load: 0.4 }),
    media: media(),
    lb: lb({ tags: [{ text: 'limit per device', tone: 'blue', icon: 'gauge' }] }),
    flags: flags({ state: 'new' }),
    api: api(-2, -8, { load: 0.5 }),
    api2: api2({ load: 0.5 }),
    cache: cache({ state: 'new', load: 0.4, tags: [{ text: '95% hits', tone: 'green', icon: 'check' }] }),
    db: db({ load: 0.3 }),
    rep: rep({ sub: 'serves reads', load: 0.4 }),
    events: events({ state: 'new', load: 0.4 }),
    pq: pq({ count: 4 }),
    senders: senders({ load: 0.5 }),
    apns: apns(),
  },
  links: routed(links('pl', 'la', 'la2', 'ac', 'a2c', 'ad', 'a2r', 'dr', 'af', 'ae', 'aq', 'qs', 'sn', 'np', 'pm', 'pc', 'cm'), { aq: [[3, 12]], ae: [[8, -5]] }),
  flows: [
    { route: ['pl', 'la', 'ac'], rate: 2.2, back: true },
    { route: ['pl', 'la2', 'a2r'], rate: 0.8, back: true },
    { route: ['ad'], rate: 0.6, kind: 'write' },
    { route: ['ae'], rate: 3, kind: 'write', speed: 1.4 },
    { route: ['af'], rate: 0.4, back: true },
    { route: ['aq', 'qs', 'sn', 'np'], rate: 1, kind: 'msg' },
    { route: ['pc'], rate: 2, back: true },
  ],
}

const s4: Scene = {
  entities: {
    phones: phones(),
    web: web({ state: 'new' }),
    cdn: cdn({ load: 0.45 }),
    media: media(),
    gw: gw({ state: 'new', load: 0.4 }),
    bffm: bffm({ state: 'new', load: 0.45 }),
    bffw: bffw({ state: 'new', load: 0.3 }),
    flags: flags(),
    api: api(10, -4, { label: 'Core API', sub: 'accounts, posts', load: 0.45 }),
    feed: feed({ state: 'new', load: 0.5 }),
    cache: cache({ load: 0.5 }),
    db: db({ load: 0.35 }),
    rep: rep({ sub: 'several, for reads', load: 0.45 }),
    events: events({ load: 0.5 }),
    wh: wh({ state: 'new' }),
    pq: pq({ count: 5 }),
    senders: senders({ load: 0.5, tags: [{ text: 'by time zone', tone: 'blue', icon: 'clock' }] }),
    apns: apns(),
  },
  links: routed(links('pg', 'wg', 'gm', 'gw2', 'ma', 'mf', 'wf', 'ac', 'ad', 'fc', 'fr', 'dr', 'af', 'fe', 'ew', 'aq', 'qs', 'sn', 'np', 'pc', 'wc', 'cm'), { aq: [[-14, 5.5]], fe: [[8, 11]] }),
  flows: [
    { route: ['pg', 'gm', 'mf', 'fc'], rate: 2.2, back: true },
    { route: ['pg', 'gm', 'ma', 'ad'], rate: 0.8, back: true },
    { route: ['wg', 'gw2', 'wf', 'fr'], rate: 0.8, back: true },
    { route: ['fe', 'ew'], rate: 2.4, kind: 'write', speed: 1.4 },
    { route: ['aq', 'qs', 'sn', 'np'], rate: 1, kind: 'msg' },
    { route: ['pc'], rate: 2, back: true },
  ],
}

const s5: Scene = {
  entities: {
    eu: eu(),
    phones: phones(),
    web: web(),
    cdn: cdn({ label: 'Edge', sub: 'hundreds of cities', load: 0.5, tags: [{ text: 'TLS + public GETs', tone: 'blue', icon: 'globe' }] }),
    media: media({ sub: 'copied per region' }),
    gw: gw({ load: 0.45 }),
    bffm: bffm({ load: 0.45 }),
    bffw: bffw({ load: 0.3 }),
    flags: flags(),
    api: api(10, -4, { label: 'Core API', sub: 'region 1', load: 0.45 }),
    feed: feed({ load: 0.5 }),
    cache: cache({ load: 0.5 }),
    db: db({ kind: 'shard', label: 'User shards', sub: 'hash(user id)', load: 0.4 }),
    rep: rep({ sub: 'per shard', load: 0.4 }),
    events: events({ load: 0.5 }),
    wh: wh(),
    dir: dir({ state: 'new' }),
    eugw: eugw({ state: 'new', load: 0.4 }),
    euapi: euapi({ state: 'new', load: 0.4 }),
    eudb: eudb({ state: 'new', load: 0.4 }),
    pq: pq({ count: 4 }),
    senders: senders({ load: 0.5 }),
    apns: apns(),
  },
  links: routed(links('pc', 'wc', 'cg', 'cm', 'gm', 'gw2', 'ma', 'mf', 'wf', 'ac', 'ad', 'fc', 'fr', 'dr', 'af', 'fe', 'ew', 'gd', 'ce', 'ee', 'ed', 'eg', 'aq', 'qs', 'sn', 'np'), { aq: [[-14, 5.5]], fe: [[20, 11]], ce: [[-10, -13.5]] }),
  flows: [
    { route: ['pc', 'cg', 'gm', 'mf', 'fc'], rate: 2, back: true },
    { route: ['pc', 'cg', 'gm', 'ma', 'ad'], rate: 0.6, back: true },
    { route: ['pc', 'ce', 'ee', 'ed'], rate: 1.2, back: true },
    { route: ['gd'], rate: 0.3, back: true },
    { route: ['fe', 'ew'], rate: 2.4, kind: 'write', speed: 1.4 },
    { route: ['aq', 'qs', 'sn', 'np'], rate: 0.8, kind: 'msg' },
  ],
}

export const blueprint: Blueprint = {
  id: 'mobile-backend',
  title: 'A mobile app backend',
  blurb: 'The server side of a phone app: small JSON over flaky networks, big media, push notifications, and old app versions that keep calling for years.',
  example: 'Think of a fitness tracker, a recipe app or a neighbourhood swap app on iOS and Android.',
  traits: ['Clients you cannot update', 'Slow, flaky networks', 'Traffic you can summon with a push'],
  assumes: 'A quarter of users open the app on a given day and make about 100 API calls each; the busiest hour runs at four times the daily average. A push to everyone brings about 4% of users back within two minutes, about 10 calls each, which is where the push spike comes from (users ÷ 300 per second if sent all at once). Each user keeps about 15 MB of photos and video. Bills are order-of-magnitude list prices for one cloud, mostly CDN bandwidth and databases. Read them as "hundreds" or "hundreds of thousands", never as quotes.',
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'photo or video bytes' },
    { kind: 'msg', label: 'push or queued job' },
    { kind: 'write', label: 'write, event or copy' },
  ],
  gauges: [
    { key: 'users', label: 'Users' },
    { key: 'peak', label: 'Peak API traffic' },
    { key: 'push', label: 'Push-to-all spike' },
    { key: 'data', label: 'Data stored' },
    { key: 'servers', label: 'Servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    phones: {
      name: 'The app on phones',
      what: 'Builds every screen itself and calls the API for small pieces of JSON. Every version you ever shipped is still out there, and you cannot roll any of them back.',
      go: 'Not Go, but it decides your API: the Go structs you send must only ever gain fields, never lose or rename them.',
      see: { story: 'rest-rpc-graphql', step: 7 },
    },
    web: {
      name: 'Web app',
      what: 'The same accounts and data in a browser. It wants different shapes and sizes of response than a phone does.',
      go: 'Same Go handlers behind it; the browser sends a cookie session where the phone sends a bearer token.',
      see: { story: 'rest-rpc-graphql', step: 9 },
    },
    cdn: {
      name: 'CDN, later the edge',
      what: 'Serves media and avatars from a city near each phone, so the bytes never cross an ocean. In the last stage it also ends TLS connections close to the user.',
      go: 'Your Go API sets `Cache-Control` and hands out stable media URLs; the CDN does the rest.',
      see: { story: 'content-delivery', step: 2 },
    },
    media: {
      name: 'Media bucket',
      what: 'Object storage for photos and video. Phones upload straight into it in parts, so a dropped connection resumes instead of restarting.',
      go: 'The API never reads the bytes: it signs a short-lived upload URL through the cloud SDK and stores the object key in Postgres.',
      see: { story: 'files-media', step: 4 },
    },
    lb: {
      name: 'Load balancer',
      what: 'One address for the API and the reason a deploy can roll through servers one at a time without dropping a sync.',
      go: 'Each Go server exposes a readiness endpoint and drains with `http.Server.Shutdown` before it exits.',
      see: { story: 'load-balancing', step: 9 },
    },
    gw: {
      name: 'API gateway',
      what: 'The front door once there are many services: checks tokens, limits each device and app version, and routes to the right backend.',
      go: 'Often an off-the-shelf proxy; when it is Go, it is middleware around `httputil.ReverseProxy`.',
      see: { story: 'service-discovery', step: 9 },
    },
    bffm: {
      name: 'Mobile BFF',
      what: 'A backend for one frontend: it calls several services and returns exactly what one phone screen needs in a single round trip.',
      go: 'A small Go service that fans out with goroutines, each call bounded by the request context deadline.',
      see: { story: 'rest-rpc-graphql', step: 2 },
    },
    bffw: {
      name: 'Web BFF',
      what: 'The same idea for the browser, owned by the web team, so web changes never force a migration on old phone apps.',
      go: 'Its own small Go binary, so the web team deploys it without touching the mobile path.',
      see: { story: 'rest-rpc-graphql', step: 3 },
    },
    api: {
      name: 'API servers',
      what: 'Answer small JSON requests and keep nothing a second copy would miss. Later the core API keeps accounts and posts while other teams split off their own services.',
      go: 'A `net/http` server with a `ServeMux`, `database/sql` pool and middleware for auth, logging and request ids.',
      see: { story: 'stateless-services', step: 5 },
    },
    api2: {
      name: 'Second API server',
      what: 'An identical copy behind the load balancer. Any request can land on either one, which is what makes scaling and deploys boring.',
      go: 'The same container image as the first; nothing on local disk, configuration from the environment.',
      see: { story: 'load-balancing', step: 1 },
    },
    feed: {
      name: 'Feed service',
      what: 'The busiest read in the app, split out so one team can change and scale it alone. It reads from the cache and the followers, never the leader.',
      go: 'Its own Go binary and deploy pipeline, called by the BFFs over HTTP or gRPC.',
      see: { story: 'design-news-feed', step: 5 },
    },
    cache: {
      name: 'Cache',
      what: 'Profiles, feeds and settings in memory. Most of what an app asks for when it opens, it asked for a minute ago.',
      go: 'Cache-aside around the store: look in Redis or Memcached, fall back to SQL, set with a TTL, and delete on write.',
      see: { story: 'caching', step: 1 },
    },
    db: {
      name: 'Postgres, later user shards',
      what: 'Accounts and everything users create: the source of truth every phone syncs against. In the last stage it is split by a hash of the user id.',
      go: 'Accessed through `database/sql` with a bounded pool (`SetMaxOpenConns`) and a timeout on every query via `context`.',
      see: { story: 'replication', step: 0 },
    },
    rep: {
      name: 'Followers',
      what: 'Copies of the database: a standby for failover first, then the place feeds and profiles are read from. A read right after your own write still goes to the leader.',
      go: 'A second `*sql.DB` pool pointed at the followers; the repository picks the leader for reads that follow a write.',
      see: { story: 'replication', step: 4 },
    },
    flags: {
      name: 'Remote config',
      what: 'Feature flags, kill switches and the minimum supported app version, all changed without an app-store review.',
      go: 'The API reads it at startup and refreshes it in the background into an `atomic.Pointer` so every request sees a consistent snapshot.',
      see: { story: 'cicd-deployments', step: 8 },
    },
    events: {
      name: 'Event stream',
      what: 'Taps, screen views and timings, sent in batches by the app and appended here instead of the database. They outnumber real requests many times over.',
      go: 'An ingest handler that validates a batch and produces it to a stream such as Kafka; consumers are Go services with their own offsets.',
      see: { story: 'batch-stream', step: 5 },
    },
    wh: {
      name: 'Warehouse',
      what: 'Where events land for product analytics, experiments and recommendations, far away from the request path.',
      go: 'Loaded by batch jobs from the stream; Go services never query it on a request path.',
      see: { story: 'batch-stream', step: 1 },
    },
    pq: {
      name: 'Push queue',
      what: 'Notifications waiting to be sent. Nothing that talks to Apple or Google ever happens inside a user request.',
      go: 'A durable queue; the API enqueues one job per audience segment, not one per device.',
      see: { story: 'message-queues', step: 2 },
    },
    senders: {
      name: 'Push senders',
      what: 'Workers that send at a steady, chosen pace, so the wave of app-opens that follows a push is one the API can serve. They also delete device tokens the providers report as dead.',
      go: 'A loop over a channel of jobs, paced by a `time.Ticker` or a token bucket, stopping cleanly when its context is cancelled.',
      see: { story: 'rate-limiting', step: 2 },
    },
    apns: {
      name: 'APNs / FCM',
      what: "Apple's and Google's push services. Only they can wake a phone: you hand them a device token and a short message.",
      go: 'Called only from the senders, over HTTP/2 with a client that reuses connections and respects their throttling replies.',
      see: { story: 'design-chat', step: 7 },
    },
    dir: {
      name: 'Global directory',
      what: 'The few facts that must be global: which region is each user’s home, and which usernames are taken. Everything else stays in its region.',
      go: 'A small, heavily cached lookup the gateway calls once per session to route a user to their region.',
      see: { story: 'cap-consistency', step: 7 },
    },
    eugw: {
      name: 'Region 2 gateway',
      what: 'The front door of the second region. Users whose home is here are served without crossing an ocean.',
      go: 'The same gateway configuration as region 1, deployed from the same pipeline.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    euapi: {
      name: 'Region 2 services',
      what: 'The same Go services, deployed from the same images, serving the users who live in this region.',
      go: 'Identical Go binaries; the region is configuration, never a code branch.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    eudb: {
      name: 'Region 2 user shards',
      what: 'The data of users whose home region this is. One person’s data sits on one shard in one region.',
      go: 'The repository resolves user id → shard → `*sql.DB`, so handlers never know which shard they hit.',
      see: { story: 'sharding', step: 4 },
    },
  },
  stages: [
    {
      title: 'A small API and a managed database',
      scale: 'up to ~2k users',
      body: [
        'A couple of thousand people have the app. The job is small: sign them in, keep what they create, send the odd notification. One Go server and a managed Postgres do all of it; a backend-as-a-service would too.',
        'One thing already differs from a website. You do not control the client. The version in the store today will still be calling this API in three years, so every endpoint is a contract from the first release. Add fields; never rename or remove them.',
        'Sign-in uses short-lived access tokens and a refresh token you can revoke. Photos are still saved to the server disk, which is the one shortcut here that will hurt.',
      ],
      changes: ['+ one Go API server', '+ managed Postgres with daily backups', '+ device tokens handed to APNs / FCM', '+ short access tokens, revocable refresh tokens'],
      watch: [
        'Uploads time out on mobile networks and restart from zero',
        'The server disk fills with photos (and they vanish with the server)',
        'The same avatar is downloaded again and again',
      ],
      values: {
        users: ['2,000', 'none'],
        peak: ['≈ 2 req/s', 'none'],
        push: ['≈ 7 req/s', 'none'],
        data: ['≈ 30 GB', 'none'],
        servers: ['1 + managed DB', 'none'],
        bill: ['≈ $60', 'none'],
      },
      scene: s0,
    },
    {
      title: 'Big bytes go around the API',
      scale: 'up to ~20k users',
      trigger: 'Media now makes up almost all the bytes. A phone on a train drops a 25 MB video upload at 80% and starts over, while the API holds a goroutine and a connection for the whole slow transfer.',
      body: [
        'The API stops touching media. The app asks for an upload link, sends the file straight to object storage in parts, retries only the part that failed, and then tells the API "done" with the object key.',
        'Downloads come from a CDN, and the app caches them on the device too. The API is left with what it is good at: small JSON, checked and written to Postgres.',
        'Keep responses shaped for the screen that asks. On 4G, three round trips cost more than one bigger answer, and "send me only what changed since this cursor" costs less than both.',
      ],
      changes: ['+ object storage for media', '+ CDN for media and avatars', '~ API signs upload links, never carries bytes', '~ Postgres gets point-in-time recovery'],
      watch: [
        'A notification to everyone brings everyone back in the same minute',
        'Sending thousands of notifications inside one request times out',
        'A deploy drops requests from phones in the middle of a sync',
      ],
      values: {
        users: ['20,000', 'none'],
        peak: ['≈ 25 req/s', 'none'],
        push: ['≈ 70 req/s', 'warn'],
        data: ['≈ 300 GB', 'none'],
        servers: ['1 + managed DB', 'none'],
        bill: ['≈ $500', 'none'],
      },
      scene: s1,
      go: {
        code: `type Presigner interface {
	PresignPut(ctx context.Context, key string, ttl time.Duration) (string, error)
}

func (s *Server) uploadURL(w http.ResponseWriter, r *http.Request) {
	user := userFrom(r.Context())
	key := fmt.Sprintf("u/%s/%s", user.ID, newID())
	url, err := s.store.PresignPut(r.Context(), key, 15*time.Minute)
	if err != nil {
		http.Error(w, "try again", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"url": url, "key": key})
}`,
        caption: 'The API hands out permission, not bandwidth. `Presigner` is our own small interface over the cloud SDK, so tests can fake it; the link expires in 15 minutes.',
        lesson: 'b6-cloud-storage',
      },
    },
    {
      title: 'A push is a spike you send yourself',
      scale: 'up to ~200k users',
      trigger: 'A notification to all users brought thousands of phones back in the same two minutes, at three times the normal peak. The single server fell over and the phones, retrying on their own, kept it down.',
      body: [
        'On a website, traffic arrives when people feel like it. On mobile you summon it: one push and a share of your users open the app within minutes. So sending becomes background work, spread out on purpose. The API puts one job per audience on a queue, and senders deliver at a pace the fleet can serve.',
        'The API now runs on two or more identical servers behind a load balancer, so deploys roll through one server at a time. The database gets a standby that can take over.',
        'Every write carries an idempotency key from the app. A tap that is retried after a timeout must not post twice. And the app backs off with jitter when calls fail, or an outage ends in a stampede.',
      ],
      changes: ['+ load balancer and a second API server', '+ push queue and paced senders', '+ standby follower for failover', '~ idempotency key on every write', '~ app retries with backoff and jitter'],
      watch: [
        'Every app-open asks for the same feed and profile as the last one',
        'Analytics events outnumber real requests and all land in Postgres',
        'One old app version loops and hammers a single endpoint',
      ],
      values: {
        users: ['200,000', 'none'],
        peak: ['≈ 250 req/s', 'none'],
        push: ['≈ 700 req/s, paced', 'good'],
        data: ['≈ 3 TB', 'none'],
        servers: ['≈ 7', 'none'],
        bill: ['≈ $4k', 'none'],
      },
      scene: s2,
      go: {
        code: `func (s *Sender) Run(ctx context.Context, jobs <-chan Push) error {
	tick := time.NewTicker(time.Second / time.Duration(s.PerSecond))
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case p := <-jobs:
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-tick.C:
			}
			err := s.provider.Send(ctx, p.Token, p.Body)
			if errors.Is(err, ErrTokenGone) {
				s.tokens.Delete(ctx, p.Token)
			} else if err != nil {
				s.retryLater(p, err)
			}
		}
	}
}`,
        caption: 'Sending is paced by a ticker, not by how fast the providers answer. Dead tokens are deleted so the next campaign does not pay for them.',
        lesson: 'b8-design-notifications',
      },
    },
    {
      title: 'Reads from memory, taps to a stream',
      scale: 'up to ~2M users',
      trigger: 'Two kinds of traffic grew out of proportion: the same reads over and over, and a flood of tiny analytics events. Both landed on the one Postgres leader, and a buggy release made one endpoint ten times busier overnight.',
      body: [
        'Reads go to a cache first; most feed and profile reads never reach the database. Reads that miss go to followers, except right after a user’s own write. Analytics events are batched on the phone, sent once a minute and appended to a stream, not inserted as rows.',
        'The front door gets limits per device and per app version, so one looping release cannot take the API down for everyone. Remote config adds feature flags, kill switches and a minimum supported version with a polite "please update" screen.',
        'Dashboards now split errors and latency by app version. When a release misbehaves, that is the first chart anyone opens.',
      ],
      changes: ['+ cache for profiles and feeds', '+ event stream for analytics', '+ remote config: flags, kill switches, min version', '~ follower serves reads', '~ rate limits per device and app version'],
      watch: [
        'iOS, Android and web each want a different shape of the same data',
        'A dozen teams queue up to change one API codebase',
        'Events pile up and nobody can ask them a question',
      ],
      values: {
        users: ['2 million', 'none'],
        peak: ['≈ 2,500 req/s', 'none'],
        push: ['≈ 7,000 req/s, paced', 'none'],
        data: ['≈ 30 TB', 'none'],
        servers: ['≈ 20', 'none'],
        bill: ['≈ $30k', 'none'],
      },
      scene: s3,
    },
    {
      title: 'A front door shaped for each client',
      scale: 'up to ~20M users',
      trigger: 'The API that began as one process became the busiest contract in the company. Every team needed to change it, every client wanted a different shape, and old app versions froze each mistake in place.',
      body: [
        'A gateway takes over the front door: it checks tokens, enforces limits and routes. Behind it, each kind of client gets its own backend-for-frontend, owned by the team that owns that client. The mobile BFF calls the services it needs in parallel and returns one answer per screen.',
        'Feed, accounts and messaging become services, each owned by one team with its own data and releases. Events reach a warehouse for analytics and experiments. Sends are staggered by time zone and slow down when the API is busy.',
        'Every request carries a deadline. When the phone gives up, nothing behind the BFF keeps working on an answer nobody will read. Backend releases go out as canaries first, because phones cannot be rolled back but servers can.',
      ],
      changes: ['+ API gateway in place of the plain load balancer', '+ a BFF per client (mobile, web)', '+ feed service split out', '+ warehouse fed by the event stream', '~ pushes staggered by time zone'],
      watch: [
        'Users on other continents wait 300 ms before any work starts',
        'The leader takes more writes than one machine can hold',
        'A regional cloud outage would take the whole app down',
      ],
      values: {
        users: ['20 million', 'none'],
        peak: ['≈ 25,000 req/s', 'none'],
        push: ['≈ 70,000 req/s, staggered', 'none'],
        data: ['≈ 300 TB', 'none'],
        servers: ['≈ 150', 'none'],
        bill: ['≈ $250k', 'none'],
      },
      scene: s4,
      go: {
        code: `func (b *BFF) home(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()

	var (
		wg      sync.WaitGroup
		profile Profile
		items   []FeedItem
		pErr    error
		fErr    error
	)
	wg.Add(2)
	go func() { defer wg.Done(); profile, pErr = b.accounts.Profile(ctx, userID(r)) }()
	go func() { defer wg.Done(); items, fErr = b.feed.Page(ctx, userID(r), cursor(r)) }()
	wg.Wait()

	if pErr != nil || fErr != nil {
		http.Error(w, "try again", http.StatusBadGateway)
		return
	}
	writeJSON(w, HomeScreen{Profile: profile, Items: items})
}`,
        caption: 'One round trip for the phone, two parallel calls behind it, both cut off by the same deadline. The screen shape lives here, not in the services.',
        lesson: 'b6-traffic-ingress-gateways',
      },
    },
    {
      title: 'Near every phone',
      scale: '~100M users, every continent',
      trigger: 'Distance became the largest part of every request: no server answers in 50 ms from 10,000 km away. And the single write leader, even sharded by user, sat in one region that could fail.',
      body: [
        'The stack is repeated in several regions and each user gets a home region where their data lives. Connections end at the edge close to the phone, and public, cacheable answers come from there without a trip to any region.',
        'Data is split by a hash of the user id, so everything one person needs sits on one shard. Only a few facts stay global: which region is each user’s home, and which usernames are taken. Ids are unique across shards and sort by time.',
        'Decide per feature how stale it may be. A like count can lag a few seconds; a purchase cannot. A write that waits for another continent adds 100 ms or more to a tap, so keep those rare.',
      ],
      changes: ['+ second region with its own gateway, services and shards', '+ global directory: user → home region', '~ CDN becomes the edge: TLS ends near the user', '~ Postgres split into user shards'],
      watch: [
        'Users who travel or move need their home region changed',
        'Cross-region features (a chat between continents) need a clear owner',
        'Push and release waves now cross time zones and regions: keep pacing them',
      ],
      values: {
        users: ['100 million', 'none'],
        peak: ['≈ 120,000 req/s', 'none'],
        push: ['≈ 330,000 req/s, never at once', 'none'],
        data: ['≈ 1.5 PB', 'none'],
        servers: ['≈ 800 in 3 regions', 'none'],
        bill: ['≈ $1.5M', 'warn'],
      },
      scene: s5,
    },
  ],
  thinking: [
    'Assume every app version you ever shipped is still calling. Change the API by adding, and keep a minimum supported version you can raise.',
    'The network to the phone is the slowest part. Count round trips and bytes on 4G before you count CPU on the server.',
    'Anything that reaches millions of phones at once (a push, a release, a retry loop) is load you create yourself. Pace it, stagger it, and add jitter.',
    'Keep big bytes and noisy events off the request path: object storage and a CDN for media, a stream for analytics.',
    'Split along the user. The cache key, the shard key and the home region all start from the user id.',
  ],
  lessons: ['b2-api-versioning-evolution', 'b8-design-notifications', 'b2-api-pagination-idempotency', 'b5-cache-cdn-http', 'b6-traffic-ingress-gateways', 'b5-async-stream-processing'],
}
