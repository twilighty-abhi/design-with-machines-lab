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
// Top band: the upload pipeline. Bottom band: watching. Middle: the small API.
const creator = (x: Extra = {}) => ent('phone', -24, -12, 'Creators', 'record + upload', x)
const viewers = (x: Extra = {}) => ent('users', -24, 16, 'Viewers', 'scroll + watch', { count: 8, ...x })
const lb = (x: Extra = {}) => ent('lb', -14, 0, 'Load balancer', 'one address', x)
const api = (sx: number, sy: number, x: Extra = {}) => ent('server', sx, sy, 'API', 'Go, small JSON', { go: 'http.Server', ...x })
const api2 = (x: Extra = {}) => ent('server', -2, 9, 'API (copy)', 'Go, small JSON', { go: 'http.Server', ...x })
const db = (x: Extra = {}) => ent('db', 12, 8, 'Postgres', 'one row per video', x)
const rep = (x: Extra = {}) => ent('replica', 12, 24, 'Follower', 'standby', x)
const store = (x: Extra = {}) => ent('storage', 10, -24, 'Object storage', 'originals + renditions', x)
const queue = (x: Extra = {}) => ent('queue', 20, -8, 'Transcode queue', 'one job per upload', { capacity: 8, ...x })
const workers = (x: Extra = {}) => ent('worker', 30, -24, 'Transcoders', 'follow the queue', { go: 'worker.Run', ...x })
const cold = (x: Extra = {}) => ent('storage', 20, -36, 'Cold tier', 'old originals', x)
const cdn = (x: Extra = {}) => ent('cdn', -12, 22, 'CDN', 'video segments', x)
const fcache = (x: Extra = {}) => ent('cache', 10, -6, 'Feed cache', 'video ids per user', x)
const search = (x: Extra = {}) => ent('search', 24, 8, 'Search', 'creators, captions', x)
const events = (x: Extra = {}) => ent('stream', 2, 34, 'View events', 'plays, skips, likes', x)
const wh = (x: Extra = {}) => ent('storage', 16, 36, 'Warehouse', 'history of every view', x)
const recs = (x: Extra = {}) => ent('job', 26, 24, 'Ranking jobs', 'recommendations', x)
const edge = (x: Extra = {}) => ent('cdn', -24, 36, 'ISP caches', 'inside the networks', x)
const store2 = (x: Extra = {}) => ent('storage', -6, -32, 'Region 2 bucket', 'nearest upload target', x)

// --- every wire used in any stage --------------------------------------------------
const L: Record<string, SceneLink> = {
  ca: { from: 'creator', to: 'api' },
  as: { from: 'api', to: 'store' },
  ad: { from: 'api', to: 'db' },
  va: { from: 'viewers', to: 'api' },
  vs: { from: 'viewers', to: 'store', label: 'straight from the bucket', via: [[7, -4]] },
  cs: { from: 'creator', to: 'store', label: 'resumable parts', via: [[8, -18]] },
  sq: { from: 'store', to: 'queue', style: 'dashed', label: 'uploaded', via: [[13, -7]] },
  qw: { from: 'queue', to: 'workers' },
  ws: { from: 'workers', to: 'store' },
  vc: { from: 'viewers', to: 'cdn' },
  cst: { from: 'cdn', to: 'store', label: 'misses only', via: [[11, 11]] },
  cl: { from: 'creator', to: 'lb' },
  vl: { from: 'viewers', to: 'lb' },
  la: { from: 'lb', to: 'api' },
  la2: { from: 'lb', to: 'api2' },
  a2d: { from: 'api2', to: 'db' },
  dr: { from: 'db', to: 'rep', style: 'dashed', label: 'replication', via: [[-7, 12]] },
  a2r: { from: 'api2', to: 'rep' },
  af: { from: 'api', to: 'fcache' },
  a2f: { from: 'api2', to: 'fcache' },
  a2s: { from: 'api2', to: 'search', via: [[-4, 4]] },
  sc: { from: 'store', to: 'cold', style: 'dashed', label: 'lifecycle rule', via: [[21, -10]] },
  wf: { from: 'workers', to: 'fcache', style: 'dashed', label: 'fill feeds', via: [[8, 2]] },
  ve: { from: 'viewers', to: 'events', style: 'dashed', label: 'player beacons', via: [[-23, -4]] },
  ew: { from: 'events', to: 'wh' },
  wr: { from: 'wh', to: 'recs' },
  rf: { from: 'recs', to: 'fcache', style: 'dashed' },
  vx: { from: 'viewers', to: 'edge' },
  xc: { from: 'edge', to: 'cdn', label: 'fill' },
  c2: { from: 'creator', to: 'store2' },
  s2s: { from: 'store2', to: 'store', style: 'dashed', label: 'copy' },
}
const links = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, L[id]]))

// --- stage scenes --------------------------------------------------------------------
const s0: Scene = {
  entities: {
    creator: creator(),
    viewers: viewers({ count: 4 }),
    api: api(-2, -9, { label: 'App server', sub: 'API + converts videos', load: 0.45 }),
    db: db({ sub: 'managed, nightly backup', load: 0.1 }),
    store: store({ tags: [{ text: 'from day one', tone: 'green', icon: 'check' }] }),
  },
  links: links('ca', 'as', 'ad', 'va', 'vs'),
  flows: [
    { route: ['ca', 'as'], rate: 0.4, kind: 'heavy', speed: 0.5 },
    { route: ['ad'], rate: 0.5, kind: 'write' },
    { route: ['va'], rate: 1.2, back: true },
    { route: ['vs'], rate: 1, kind: 'heavy', speed: 0.7 },
  ],
}

const s1: Scene = {
  entities: {
    creator: creator(),
    viewers: viewers({ count: 6 }),
    api: api(-2, -9, { load: 0.3, tags: [{ text: 'signs upload links', tone: 'green', icon: 'key' }] }),
    db: db({ load: 0.15 }),
    store: store(),
    queue: queue({ state: 'new', count: 3 }),
    workers: workers({ state: 'new', load: 0.6 }),
    cdn: cdn({ state: 'new', load: 0.3 }),
  },
  links: links('ca', 'ad', 'va', 'cs', 'sq', 'qw', 'ws', 'vc', 'cst'),
  flows: [
    { route: ['ca', 'ad'], rate: 0.5, back: true },
    { route: ['cs'], rate: 0.5, kind: 'heavy', speed: 0.6 },
    { route: ['sq', 'qw'], rate: 0.5, kind: 'msg' },
    { route: ['ws'], rate: 0.5, kind: 'heavy', speed: 0.8 },
    { route: ['va'], rate: 1, back: true },
    { route: ['vc'], rate: 2, kind: 'heavy', speed: 0.9 },
    { route: ['cst'], rate: 0.3, kind: 'heavy', speed: 0.7 },
  ],
}

const s2: Scene = {
  entities: {
    creator: creator(),
    viewers: viewers({ tags: [{ text: 'player picks quality', tone: 'blue', icon: 'gauge' }] }),
    lb: lb({ state: 'new' }),
    api: api(-2, -9, { load: 0.45 }),
    api2: api2({ state: 'new', load: 0.45 }),
    db: db({ load: 0.3 }),
    rep: rep({ state: 'new' }),
    store: store(),
    queue: queue({ count: 6 }),
    workers: workers({ load: 0.75, tags: [{ text: '3 → 12 by queue depth', tone: 'blue', icon: 'trend' }] }),
    cdn: cdn({ load: 0.5, tags: [{ text: '4 s segments', tone: 'gray', icon: 'layers' }] }),
  },
  links: links('cl', 'vl', 'la', 'la2', 'ad', 'a2d', 'dr', 'cs', 'sq', 'qw', 'ws', 'vc', 'cst'),
  flows: [
    { route: ['vl', ['la', 'la2']], pick: 'rr', rate: 2.4, back: true },
    { route: ['cl', 'la', 'ad'], rate: 0.5, kind: 'write' },
    { route: ['dr'], rate: 0.5, kind: 'write' },
    { route: ['cs'], rate: 0.8, kind: 'heavy', speed: 0.6 },
    { route: ['sq', 'qw'], rate: 1, kind: 'msg' },
    { route: ['ws'], rate: 1, kind: 'heavy', speed: 0.8 },
    { route: ['vc'], rate: 3, kind: 'heavy', speed: 1 },
    { route: ['cst'], rate: 0.3, kind: 'heavy', speed: 0.7 },
  ],
}

const s3: Scene = {
  entities: {
    creator: creator(),
    viewers: viewers(),
    lb: lb({ tags: [{ text: 'upload quota', tone: 'blue', icon: 'gauge' }] }),
    api: api(-2, -9, { load: 0.4 }),
    api2: api2({ load: 0.4 }),
    db: db({ load: 0.3 }),
    rep: rep({ sub: 'serves video pages', load: 0.4 }),
    store: store({ sub: 'hot: last 60 days' }),
    cold: cold({ state: 'new' }),
    queue: queue({ count: 4 }),
    workers: workers({ load: 0.7 }),
    cdn: cdn({ load: 0.55, tags: [{ text: '98% hits', tone: 'green', icon: 'check' }] }),
    fcache: fcache({ state: 'new', load: 0.45 }),
    search: search({ state: 'new', load: 0.3 }),
  },
  links: links('cl', 'vl', 'la', 'la2', 'af', 'ad', 'a2r', 'a2s', 'dr', 'cs', 'sq', 'qw', 'ws', 'wf', 'sc', 'vc', 'cst'),
  flows: [
    { route: ['vl', 'la', 'af'], rate: 2.2, back: true },
    { route: ['vl', 'la2', 'a2r'], rate: 0.8, back: true },
    { route: ['a2s'], rate: 0.4, back: true },
    { route: ['cs'], rate: 0.8, kind: 'heavy', speed: 0.6 },
    { route: ['sq', 'qw'], rate: 1, kind: 'msg' },
    { route: ['wf'], rate: 0.6, kind: 'msg' },
    { route: ['sc'], rate: 0.3, kind: 'heavy', speed: 0.5 },
    { route: ['vc'], rate: 3, kind: 'heavy', speed: 1 },
  ],
}

const s4: Scene = {
  entities: {
    creator: creator(),
    viewers: viewers(),
    lb: lb(),
    api: api(-2, -9, { load: 0.45 }),
    api2: api2({ load: 0.45 }),
    db: db({ kind: 'shard', label: 'Video metadata', sub: 'sharded by video id', load: 0.35 }),
    rep: rep({ sub: 'per shard', load: 0.4 }),
    store: store({ sub: 'hot: last 60 days' }),
    cold: cold(),
    queue: queue({ count: 5 }),
    workers: workers({ load: 0.7, tags: [{ text: '+ safety checks', tone: 'violet', icon: 'shield' }] }),
    cdn: cdn({ load: 0.6 }),
    fcache: fcache({ load: 0.5 }),
    search: search({ load: 0.35 }),
    events: events({ state: 'new', load: 0.5 }),
    wh: wh({ state: 'new' }),
    recs: recs({ state: 'new', load: 0.5 }),
  },
  links: links('cl', 'vl', 'la', 'la2', 'af', 'ad', 'a2r', 'a2s', 'dr', 'cs', 'sq', 'qw', 'ws', 'wf', 'sc', 'vc', 'cst', 've', 'ew', 'wr', 'rf'),
  flows: [
    { route: ['vl', 'la', 'af'], rate: 2, back: true },
    { route: ['vl', 'la2', 'a2r'], rate: 0.6, back: true },
    { route: ['cs'], rate: 0.8, kind: 'heavy', speed: 0.6 },
    { route: ['sq', 'qw'], rate: 1, kind: 'msg' },
    { route: ['vc'], rate: 3, kind: 'heavy', speed: 1 },
    { route: ['ve', 'ew'], rate: 3, kind: 'write', speed: 1.4 },
    { route: ['wr', 'rf'], rate: 0.4, kind: 'msg', speed: 0.7 },
  ],
}

const s5: Scene = {
  entities: {
    creator: creator({ sub: 'on every continent' }),
    viewers: viewers(),
    lb: lb(),
    api: api(-2, -9, { load: 0.45 }),
    api2: api2({ load: 0.45 }),
    db: db({ kind: 'shard', label: 'Video metadata', sub: 'sharded by video id', load: 0.35 }),
    rep: rep({ sub: 'per shard, per region', load: 0.4 }),
    store: store({ sub: 'hot: last 60 days' }),
    store2: store2({ state: 'new', tags: [{ text: 'converts locally', tone: 'blue', icon: 'zap' }] }),
    cold: cold(),
    queue: queue({ count: 4 }),
    workers: workers({ load: 0.65 }),
    cdn: cdn({ load: 0.4, sub: 'the long tail' }),
    edge: edge({ state: 'new', load: 0.6, tags: [{ text: 'popular videos', tone: 'green', icon: 'trend' }] }),
    fcache: fcache({ load: 0.5 }),
    search: search({ load: 0.35 }),
    events: events({ load: 0.55 }),
    wh: wh(),
    recs: recs({ load: 0.5 }),
  },
  links: links('cl', 'vl', 'la', 'la2', 'af', 'ad', 'a2r', 'a2s', 'dr', 'cs', 'c2', 's2s', 'sq', 'qw', 'ws', 'wf', 'sc', 'vx', 'xc', 'vc', 'cst', 've', 'ew', 'wr', 'rf'),
  flows: [
    { route: ['vl', 'la', 'af'], rate: 2, back: true },
    { route: ['c2'], rate: 0.6, kind: 'heavy', speed: 0.7 },
    { route: ['s2s'], rate: 0.4, kind: 'write', speed: 0.6 },
    { route: ['sq', 'qw'], rate: 0.8, kind: 'msg' },
    { route: ['vx'], rate: 3, kind: 'heavy', speed: 1.2 },
    { route: ['xc'], rate: 0.4, kind: 'heavy', speed: 0.8 },
    { route: ['vc'], rate: 1, kind: 'heavy', speed: 1 },
    { route: ['ve', 'ew'], rate: 3, kind: 'write', speed: 1.4 },
    { route: ['wr', 'rf'], rate: 0.4, kind: 'msg', speed: 0.7 },
  ],
}

export const blueprint: Blueprint = {
  id: 'media-sharing',
  title: 'A photo and video sharing app',
  blurb: 'People post short videos and photos; many more people watch. Requests are few and small, bytes are enormous, so storage and bandwidth drive every decision.',
  example: 'Think of a short-video app, a photo community or a platform for cooking clips.',
  traits: ['Few requests, huge bytes', 'Written once, watched many times', 'Bandwidth is the bill'],
  assumes: 'A posted video is a ~30 MB phone recording, stored as the original plus four smaller renditions (about 60 MB in all). On average each video is watched about 100 times and a view delivers ~5 MB, because people skip and the player often picks a lower quality. About 30% of users open the app each day and make ~50 small API calls; the evening peak is three times the average. Storage grows forever unless old files move to colder tiers. Bills are order-of-magnitude list prices, mostly CDN bandwidth, storage and transcoding; large volumes get much lower negotiated prices. Read them as "hundreds" or "millions", not as quotes.',
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'video bytes' },
    { kind: 'msg', label: 'job or event' },
    { kind: 'write', label: 'row, copy or view event' },
  ],
  gauges: [
    { key: 'users', label: 'Users · uploads' },
    { key: 'peak', label: 'Peak API traffic' },
    { key: 'stored', label: 'Video stored' },
    { key: 'egress', label: 'Video served / month' },
    { key: 'servers', label: 'Servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    creator: {
      name: 'Creators',
      what: 'People recording and posting from their phones, often on weak mobile connections. Uploads must survive a dropped signal.',
      go: 'The app uploads in parts to a URL the Go API signed, then reports the object key back.',
      see: { story: 'files-media', step: 4 },
    },
    viewers: {
      name: 'Viewers',
      what: 'Far more people than creators. They scroll a feed and watch, and their players pick a quality that fits their connection.',
      go: 'The player fetches a playlist URL from the Go API, then pulls segments from the CDN on its own.',
      see: { story: 'files-media', step: 7 },
    },
    lb: {
      name: 'Load balancer',
      what: 'One address for the API, rolling deploys and, later, the place that limits how much one account can upload in a day.',
      go: 'Each Go server exposes a readiness check and drains in-flight requests with `http.Server.Shutdown` on deploy.',
      see: { story: 'load-balancing', step: 1 },
    },
    api: {
      name: 'API servers',
      what: 'Sign-in, captions, follows, feeds and upload links: small requests about videos. After the first stage they never touch a video byte.',
      go: 'A `net/http` service with `database/sql`; handlers return JSON in milliseconds because nothing heavy runs inside a request.',
      see: { story: 'files-media', step: 3 },
    },
    api2: {
      name: 'Second API server',
      what: 'An identical stateless copy, so one server can be deployed or lost without anyone noticing.',
      go: 'The same container image; uploads never touch its disk, so any copy can serve any request.',
      see: { story: 'stateless-services', step: 5 },
    },
    db: {
      name: 'Video metadata',
      what: 'One small row per video: owner, caption, object keys, status (uploading, processing, ready, removed). The facts, never the bytes. Sharded by video id at large scale.',
      go: 'Postgres through `database/sql`; a status column drives what the app shows ("processing…").',
      see: { story: 'files-media', step: 1 },
    },
    rep: {
      name: 'Followers',
      what: 'Copies of the metadata: a standby first, then the place video pages and profiles are read from.',
      go: 'A separate read pool in Go; writes and read-your-own-write paths use the leader pool.',
      see: { story: 'replication', step: 2 },
    },
    store: {
      name: 'Object storage',
      what: 'Every original and every rendition, from the first day. Durable, practically unlimited and far cheaper per terabyte than any database or server disk.',
      go: 'Accessed through the cloud SDK or an S3-compatible client; the Go code stores keys, not paths on a disk.',
      see: { story: 'files-media', step: 1 },
    },
    queue: {
      name: 'Transcode queue',
      what: 'Each finished upload becomes one job. A burst of uploads becomes a backlog to work through, not an outage.',
      go: 'A durable queue whose messages are acknowledged only after the renditions are written.',
      see: { story: 'message-queues', step: 2 },
    },
    workers: {
      name: 'Transcoders',
      what: 'Turn each original into the renditions people watch, plus thumbnails, then mark the video ready. Their number follows the queue depth, and they can run on cheap interruptible machines.',
      go: 'A Go loop that receives a job, runs `ffmpeg` with `exec.CommandContext`, uploads the results and acks.',
      see: { story: 'files-media', step: 5 },
    },
    cold: {
      name: 'Cold tier',
      what: 'Originals and rarely watched renditions moved by a lifecycle rule to a storage class that costs a fraction per terabyte but is slower and pricier to read.',
      go: 'Configured as a bucket lifecycle rule, not code; the Go side only needs to handle slower reads of old originals.',
      see: { story: 'files-media', step: 10 },
    },
    cdn: {
      name: 'CDN',
      what: 'Where watching happens. Video segments are cached near each viewer, so your own servers almost never send a video byte.',
      go: 'Objects get immutable, content-addressed keys, so the API can set long `Cache-Control` lifetimes and never purge.',
      see: { story: 'content-delivery', step: 2 },
    },
    fcache: {
      name: 'Feed cache',
      what: 'Each user’s home feed as a ready-made list of video ids, filled when someone they follow posts and topped up by ranking jobs.',
      go: 'A sorted set per user in Redis; the Go handler reads ids by cursor and hydrates them in one batched lookup.',
      see: { story: 'design-news-feed', step: 5 },
    },
    search: {
      name: 'Search index',
      what: 'Creators, captions and tags with ranking and typo tolerance, kept in step with the metadata through change events.',
      go: 'A Go consumer reads metadata change events and updates the index, so search never queries Postgres.',
      see: { story: 'pubsub-events', step: 5 },
    },
    events: {
      name: 'View events',
      what: 'Every play, skip, watch time and like, appended as it happens. Billions a day: far too many for the database, and late or duplicated by design.',
      go: 'An ingest endpoint that accepts batches and produces them to a stream; consumers in Go track their own offsets.',
      see: { story: 'batch-stream', step: 5 },
    },
    wh: {
      name: 'Warehouse',
      what: 'The full history behind creator stats, recommendations, moderation and the finance report on what bandwidth cost.',
      go: 'Loaded from the event stream by batch jobs; Go services never query it inside a request.',
      see: { story: 'batch-stream', step: 1 },
    },
    recs: {
      name: 'Ranking jobs',
      what: 'Batch and streaming jobs that learn what each viewer will watch next and write candidates into the feed cache.',
      go: 'Often not Go; they write their output somewhere a Go service can read quickly, such as the feed cache.',
      see: { story: 'batch-stream', step: 10 },
    },
    edge: {
      name: 'ISP caches',
      what: 'Cache servers placed inside internet providers’ networks, holding the most popular videos one hop from viewers. The CDN keeps the long tail.',
      go: 'No Go here: placement jobs decide what to pre-load, using popularity from the warehouse.',
      see: { story: 'content-delivery', step: 9 },
    },
    store2: {
      name: 'Region 2 bucket',
      what: 'Uploads go to the nearest region and are converted there, then copied to the others. A creator in Jakarta never uploads to Virginia.',
      go: 'The API signs upload URLs for the bucket in the creator’s nearest region, chosen from configuration.',
      see: { story: 'redundancy-failover', step: 9 },
    },
  },
  stages: [
    {
      title: 'One server, files already in a bucket',
      scale: 'up to ~100 uploads a day',
      body: [
        'One Go server runs the API and converts each upload itself. Metadata goes to a managed Postgres. The videos go to object storage from day one, because moving petabytes off a server disk later is the one change here that really hurts.',
        'Already this app is unusual: few requests, enormous bytes. Even now, serving video straight from the bucket costs more than the server does. Almost every stage from here is about bytes.',
        'Two habits to start early: strip location data hidden in a video’s metadata before anyone else can see it, and keep the database small so its backups stay fast.',
      ],
      changes: ['+ one Go app server', '+ managed Postgres for metadata', '+ object storage for every file', '~ conversion runs on the same server'],
      watch: [
        'Uploads from phones fail at 90% and restart from zero',
        'A conversion makes the whole app slow for everyone',
        'Bucket egress becomes the biggest line on the bill',
      ],
      values: {
        users: ['5k · 100/day', 'none'],
        peak: ['≈ 3 req/s', 'none'],
        stored: ['≈ 1 TB', 'none'],
        egress: ['≈ 1.5 TB', 'warn'],
        servers: ['1 + managed DB', 'none'],
        bill: ['≈ $250', 'none'],
      },
      scene: s0,
    },
    {
      title: 'Upload around the server, convert behind it',
      scale: 'up to ~1,000 uploads a day',
      trigger: 'Uploading and converting were both slow, heavy and unreliable, and both ran inside the one server. A video converting on four cores made every feed request wait, and dropped uploads started over.',
      body: [
        'The phone sends the file straight to object storage, in parts, using a link the API signed. A dropped connection resumes from the last part that arrived.',
        'When the upload completes, the bucket emits an event and a job lands on a queue. Workers pick jobs up, make the renditions and thumbnails, and mark the video ready. The app shows "processing" in the meantime and moves on.',
        'A CDN now serves the files, so popular videos are fetched from the bucket once per region instead of once per view.',
      ],
      changes: ['+ direct, resumable uploads to object storage', '+ transcode queue', '+ transcoding workers', '+ CDN in front of the bucket', '− conversion inside the API server'],
      watch: [
        'Viewers on slow networks stall while those on fibre get blurry video',
        'The queue grows every evening and drains by morning',
        'A failed deploy or one server crash takes the app offline',
      ],
      values: {
        users: ['50k · 1k/day', 'none'],
        peak: ['≈ 25 req/s', 'none'],
        stored: ['≈ 10 TB', 'none'],
        egress: ['≈ 15 TB', 'none'],
        servers: ['≈ 4', 'none'],
        bill: ['≈ $1.5k', 'none'],
      },
      scene: s1,
      go: {
        code: `func (w *Worker) Run(ctx context.Context) error {
	for {
		job, err := w.queue.Receive(ctx)
		if err != nil {
			return err // context cancelled: stop taking work
		}
		if err := w.transcode(ctx, job.Key); err != nil {
			slog.Warn("transcode failed", "video", job.VideoID, "err", err)
			continue // no ack: the queue hands it out again later
		}
		if err := w.videos.MarkReady(ctx, job.VideoID); err != nil {
			continue
		}
		job.Ack()
	}
}`,
        caption: 'Ack only after the renditions exist and the row says ready. A job can run twice after a crash, so `transcode` overwrites the same keys and is safe to repeat.',
        lesson: 'l4-worker-pool',
      },
    },
    {
      title: 'Adaptive streaming, workers that follow the queue',
      scale: 'up to ~10k uploads a day',
      trigger: 'One file per video did not fit anyone: phones on 3G stalled and fibre viewers got low quality. Meanwhile the evening upload burst left the fixed set of workers hours behind.',
      body: [
        'Each video is encoded into a ladder of qualities and cut into short segments with a playlist (HLS or DASH). The player measures its own bandwidth and switches quality every few seconds, so playback starts fast and rarely stalls.',
        'Workers scale with the queue: more when the backlog grows, fewer at night. They can run on cheap interruptible machines, because an interrupted job simply goes back on the queue.',
        'The API runs as two or more copies behind a load balancer, and the database gets a standby. Watch the queue’s oldest-job age, not just its length: that is what creators feel.',
      ],
      changes: ['+ load balancer and a second API server', '+ standby follower', '~ renditions become a quality ladder in 4 s segments', '~ worker count follows queue depth'],
      watch: [
        'Building each feed on request hits the database on every scroll',
        'Storage grows by hundreds of terabytes and nobody watches most of it',
        'People ask to search for creators and captions',
      ],
      values: {
        users: ['500k · 10k/day', 'none'],
        peak: ['≈ 250 req/s', 'none'],
        stored: ['≈ 150 TB', 'warn'],
        egress: ['≈ 150 TB', 'none'],
        servers: ['≈ 10–20', 'none'],
        bill: ['≈ $12k', 'none'],
      },
      scene: s2,
      go: {
        code: `var ladder = []struct {
	Name   string
	Height int
	Kbps   int
}{
	{"1080p", 1080, 5000}, {"720p", 720, 2800}, {"480p", 480, 1200}, {"240p", 240, 400},
}

func encode(ctx context.Context, src, dir string) error {
	for _, r := range ladder {
		out := filepath.Join(dir, r.Name+".mp4")
		cmd := exec.CommandContext(ctx, "ffmpeg", "-y", "-i", src,
			"-vf", fmt.Sprintf("scale=-2:%d", r.Height),
			"-c:v", "libx264", "-b:v", fmt.Sprintf("%dk", r.Kbps),
			"-c:a", "aac", out)
		if err := cmd.Run(); err != nil {
			return fmt.Errorf("encode %s: %w", r.Name, err)
		}
	}
	return nil
}`,
        caption: 'One encode per rung of the ladder, killed if the job’s context is cancelled. A packaging step then cuts each rendition into segments and writes the playlists. Bitrates here are illustrative.',
        lesson: 'b8-design-video-streaming',
      },
    },
    {
      title: 'Feeds from memory, old files in the cold',
      scale: 'up to ~100k uploads a day',
      trigger: 'Every scroll rebuilt a feed from follows and recent posts in Postgres, and storage grew by several terabytes a day while most videos stopped being watched after a week.',
      body: [
        'Feeds are precomputed. When a video becomes ready, a fan-out step adds its id to each follower’s list in a feed cache, and the API reads a page of ids and hydrates them in one batched lookup. Accounts with millions of followers are merged in at read time instead.',
        'A lifecycle rule moves originals and rarely watched renditions to a cold storage class after 60 days. Cold storage is cheaper per terabyte but slower and pricier to read, so keep the renditions people still watch hot.',
        'Search gets its own index, fed from metadata changes. Uploads get a daily quota per account, which also stops abuse.',
      ],
      changes: ['+ feed cache filled at post time', '+ cold storage tier with lifecycle rules', '+ search index', '~ follower serves video pages', '~ upload quota per account'],
      watch: [
        'Nobody can say which videos are worth recommending',
        'Moderators find bad uploads only after viewers report them',
        'Metadata writes and rows outgrow a single leader',
      ],
      values: {
        users: ['5M · 100k/day', 'none'],
        peak: ['≈ 2,500 req/s', 'none'],
        stored: ['≈ 2 PB, ¾ cold', 'good'],
        egress: ['≈ 1.5 PB', 'none'],
        servers: ['≈ 120', 'none'],
        bill: ['≈ $65k', 'none'],
      },
      scene: s3,
      go: {
        code: `func (f *Feeds) Page(ctx context.Context, user string, after int64, n int) ([]Video, error) {
	ids, err := f.cache.Range(ctx, "feed:"+user, after, n)
	if errors.Is(err, ErrMiss) {
		// Slow path: rebuild from follows + recent posts, then refill the cache.
		ids, err = f.rebuild(ctx, user, after, n)
	}
	if err != nil {
		return nil, err
	}
	return f.videos.GetMany(ctx, ids) // one batched lookup, usually cached too
}`,
        caption: 'The feed is a list of ids read by cursor, then hydrated in one call. A cache miss has a slow but correct path, so losing the cache is a slowdown, not an outage.',
        lesson: 'b8-design-news-feed',
      },
    },
    {
      title: 'Every view becomes data',
      scale: 'up to ~1M uploads a day',
      trigger: 'The product question changed from "can we serve it?" to "what should each person see next?", and the answer was locked in billions of plays nobody recorded in a usable way.',
      body: [
        'Players send batches of view events (play, watch time, skip, like) to an event stream. They land in a warehouse that feeds creator statistics, recommendations and the cost report on bandwidth. Events arrive late and twice, so counts are deduplicated and windowed, and view counts on screen are allowed to lag.',
        'Ranking jobs read the history and write candidate videos into each feed. Transcoders gain safety checks: every upload is scanned before it is ready, not after someone reports it.',
        'Metadata is sharded by video id. A user’s own list of uploads becomes a secondary index, because that query no longer lives on one shard.',
      ],
      changes: ['+ view event stream from players', '+ warehouse', '+ ranking jobs writing into feeds', '+ safety checks in the pipeline', '~ metadata sharded by video id'],
      watch: [
        'CDN bandwidth is the single largest cost line',
        'Creators far from your region wait minutes for uploads to process',
        'One viral video can saturate a CDN region',
      ],
      values: {
        users: ['50M · 1M/day', 'none'],
        peak: ['≈ 25,000 req/s', 'none'],
        stored: ['≈ 20 PB', 'none'],
        egress: ['≈ 15 PB', 'warn'],
        servers: ['≈ 1,500', 'none'],
        bill: ['≈ $500k', 'none'],
      },
      scene: s4,
    },
    {
      title: 'Closer to the viewer than any CDN',
      scale: '~5M uploads a day, worldwide',
      trigger: 'Bandwidth dwarfed every other cost, and the hottest videos were crossing the same peering links millions of times a day. Creators on other continents waited for their uploads to reach one region.',
      body: [
        'The most popular videos are pushed into cache servers placed inside internet providers’ own networks, one hop from viewers. The CDN keeps the long tail. Placement follows popularity: what the warehouse says is trending tonight goes to the edge before the evening peak.',
        'Uploads go to the nearest region, are converted there and copied to the others. Metadata is replicated across regions, and each video has one home region that takes its writes.',
        'From here the moves repeat: bring bytes closer to viewers, spend less per stored byte as files age, and keep every heavy step off the request path.',
      ],
      changes: ['+ caches inside ISP networks for popular videos', '+ upload and transcode in the nearest region', '~ CDN keeps the long tail', '~ metadata replicated across regions'],
      watch: [
        'Edge placement guesses wrong and the CDN takes the surprise hit',
        'Takedowns and deletions must reach every copy in every region and tier',
        'Storage keeps growing: revisit which renditions are worth keeping',
      ],
      values: {
        users: ['300M · 5M/day', 'none'],
        peak: ['≈ 150,000 req/s', 'none'],
        stored: ['≈ 100 PB', 'none'],
        egress: ['≈ 100 PB', 'none'],
        servers: ['≈ 10,000 incl. edge', 'none'],
        bill: ['≈ $3M+', 'warn'],
      },
      scene: s5,
    },
  ],
  thinking: [
    'Follow the bytes. Requests are cheap here; storage and bandwidth set the architecture and the bill.',
    'Nothing heavy inside a request: uploads go around the API, conversion goes behind a queue, and the user sees a status instead of a spinner.',
    'Write once, read a hundred times: convert ahead of time, precompute feeds, and push popular bytes as close to viewers as you can.',
    'Data has a temperature. New videos are hot, most go cold within weeks, and the storage class should follow.',
    'Make every pipeline step safe to repeat. Jobs get redelivered, events arrive twice, and an idempotent step turns both into non-events.',
  ],
  lessons: ['b8-design-video-streaming', 'b6-cloud-storage', 'b5-cache-cdn-http', 'b5-scale-queues-backpressure', 'b8-design-news-feed', 'b5-async-stream-processing'],
}
