import type { GaugeValues, Spot } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag } from '../../types/story.ts'

// A photo-proofing app: wedding photographers upload galleries, couples sign in and pick
// their favourites. One Go binary on three VMs. We zoom into Server A; B and C run the
// same binary and hold the same kinds of things.
type E = Partial<SceneEntity>
type Patch = Partial<Record<string, E>>

const tag = (text: string, tone: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })

const ents = (p: Patch = {}): Record<string, SceneEntity> => {
  const e = (id: string, b: SceneEntity): SceneEntity => ({ ...b, ...p[id] })
  return {
    users: e('users', { kind: 'users', x: -2, y: -11, count: 7, label: 'Couples', sub: 'and photographers' }),
    lb: e('lb', { kind: 'lb', x: -9, y: -3, label: 'Load balancer', sub: 'health-checked pool' }),
    zone: e('zone', { kind: 'region', x: 8, y: 0.5, w: 20, h: 18, label: 'Server A (one of 3)' }),
    a: e('a', { kind: 'server', x: 3, y: -4, label: 'Go app', sub: 'proofs binary', go: 'http.Server', load: 0.4 }),
    sess: e('sess', { kind: 'kv', x: 11, y: -5, label: 'Sessions', sub: 'Go map in memory', go: 'map[string]Session' }),
    disk: e('disk', { kind: 'storage', x: 16, y: 0, label: 'Uploads', sub: 'local disk /var/proofs', go: 'os.Create' }),
    cron: e('cron', { kind: 'goroutine', x: 3, y: 3, label: 'Reminder loop', sub: 'started in main()', go: 'time.NewTicker' }),
    lcache: e('lcache', { kind: 'cache', x: 7.5, y: 8.5, label: 'Price list cache', sub: 'in memory, 5 min TTL' }),
    b: e('b', { kind: 'server', x: -9.5, y: 4.5, label: 'Server B', sub: 'same binary', load: 0.4 }),
    c: e('c', { kind: 'server', x: -4, y: 15, label: 'Server C', sub: 'same binary', load: 0.4 }),
    db: e('db', { kind: 'db', x: 7, y: 15, label: 'Postgres', sub: 'shared by all', load: 0.3 }),
  }
}

const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => {
  const l: Record<string, SceneLink> = {
    ul: { from: 'users', to: 'lb' },
    la: { from: 'lb', to: 'a' },
    lb2: { from: 'lb', to: 'b' },
    lc: { from: 'lb', to: 'c', via: [[-4, -3]] },
    as: { from: 'a', to: 'sess' },
    ad: { from: 'a', to: 'disk' },
    ac: { from: 'a', to: 'cron', style: 'dashed' },
    al: { from: 'a', to: 'lcache', via: [[7.5, -4]] },
    adb: { from: 'a', to: 'db', via: [[5, -4], [5, 15]] },
    bdb: { from: 'b', to: 'db', via: [[-9.5, 10], [7, 10]] },
    cdb: { from: 'c', to: 'db' },
  }
  for (const [k, x] of Object.entries(extra)) l[k] = { ...l[k], ...x } as SceneLink
  return l
}

const flows = (o: { front?: string[]; extra?: SceneFlow[] } = {}): SceneFlow[] => [
  { route: ['ul', o.front ?? ['la', 'lb2', 'lc']], pick: 'rr', rate: 2.4, back: true },
  { route: ['as'], rate: 0.8, back: true },
  { route: ['adb'], rate: 0.6, back: true },
  ...(o.extra ?? []),
]

const scene = (p: Patch = {}, l: Record<string, Partial<SceneLink>> = {}, f?: SceneFlow[]): Scene => ({ entities: ents(p), links: links(l), flows: f ?? flows() })

// Server A is being removed by a scale-in: drawn as going down, with what it held.
const removed = (p: Patch, f?: SceneFlow[]): Scene =>
  scene(
    { a: { state: 'down', load: 0, tags: [tag('scaled in', 'red', 'ban')] }, zone: { label: 'Server A (removed)' }, ...p },
    { la: { style: 'cut' } },
    f ?? flows({ front: ['lb2', 'lc'], extra: [] }).filter((x) => x.route[0] !== 'as' && x.route[0] !== 'adb'),
  )

// Every server's loop fires at 21:00 and each one emails every couple.
const cronScene = (): Scene => {
  const s = scene({
    cron: { state: 'hot', tags: [tag('one per server', 'red', 'refresh')] },
    b: { tags: [tag('own loop', 'amber', 'refresh')] },
    c: { tags: [tag('own loop', 'amber', 'refresh')] },
  })
  s.entities.mail = { kind: 'service', x: -4, y: 22, label: 'Email provider', tags: [tag('3 copies each', 'red', 'mail')] }
  s.links = { ...s.links, cm: { from: 'cron', to: 'mail', via: [[3, 22]] }, bm: { from: 'b', to: 'mail', via: [[-9.5, 22]] }, cm2: { from: 'c', to: 'mail' } }
  s.flows = [
    ...flows(),
    { route: ['cm'], rate: 1.2, kind: 'msg' },
    { route: ['bm'], rate: 1.2, kind: 'msg' },
    { route: ['cm2'], rate: 1.2, kind: 'msg' },
  ]
  return s
}

const v = (out: GaugeValues[string], inn: GaugeValues[string], deploy: GaugeValues[string]): GaugeValues => ({ out, in: inn, deploy })

export const item: Spot = {
  id: 'pinned-state',
  kind: 'spot',
  title: 'What stops these servers from autoscaling?',
  blurb: 'You want servers to come and go with demand. Three things inside each one will not let them.',
  part: 'scaling',
  level: 'beginner',
  minutes: 5,
  legend: ['req', 'res', 'fail', { kind: 'msg', label: 'reminder email' }],
  lessons: ['b5-strat-stateless-autoscaling', 'b2-ops-stateless-disposable', 'l5-sessions', 'b7-sec-sessions-jwt', 'l5-in-memory-cache'],
  gauges: [
    { key: 'out', label: 'Scale out 3 → 6' },
    { key: 'in', label: 'Scale in 6 → 3' },
    { key: 'deploy', label: 'Rolling deploy' },
  ],
  brief: [
    'Proof galleries get busy on Sunday evenings, after weddings, and quiet by midnight. The plan: let the cloud add servers at 18:00 and remove them at 23:00, and replace every server on each deploy.',
    'The scene zooms into Server A. Sessions live in a Go map. Uploaded photos are written to the VM\'s own disk. `main()` starts a goroutine that sends the nightly "your gallery closes soon" emails. A small in-memory cache keeps the price list for five minutes. Everything else is in Postgres, which all servers share.',
  ],
  ask: 'Click the three things inside a server that tie users or work to that particular server.',
  start: { scene: scene(), values: v(['planned 18:00', 'none'], ['planned 23:00', 'none'], ['twice a week', 'none']) },
  targets: {
    sess: {
      name: 'In-memory sessions',
      right: true,
      verdict: 'best',
      title: 'Yes: users are pinned to one process',
      why: [
        'A session in a Go map exists in one process. A new server knows nobody, so the balancer must keep each user on "their" server (sticky sessions), which stops it spreading load onto the new ones. When a server is removed, or restarted by a deploy, everyone it remembered is signed out mid-selection.',
        'Fix: keep sessions in a shared store (Redis, Postgres) or in a signed, short-lived cookie the request carries. Then any server can serve anyone, and removing one is a non-event.',
      ],
      scene: removed({ sess: { state: 'down', tags: [tag('180 sessions lost', 'red', 'alert')] }, users: { tags: [tag('signed out', 'red', 'lock')] } }),
      values: v(['new servers idle', 'bad'], ['users signed out', 'bad'], ['everyone signed out', 'bad']),
      see: { story: 'stateless-services', step: 3 },
    },
    disk: {
      name: 'Uploads on local disk',
      right: true,
      verdict: 'best',
      title: 'Yes: the photos live on one machine',
      why: [
        'A photo uploaded to Server A exists only on A\'s disk. Requests for it that land on B or C get a 404. Scale-in deletes the VM, and its disk with it: a photographer\'s gallery is simply gone.',
        'Fix: write uploads to object storage (or a shared file service) and keep only the key in Postgres. Better still, let the browser upload straight to the bucket with a short-lived signed URL, so big files never pass through your Go servers at all.',
      ],
      scene: removed({ disk: { state: 'down', tags: [tag('2,400 photos gone', 'red', 'alert')] }, b: { tags: [tag('404 photo', 'red', 'alert')] } }),
      values: v(['photos 404 elsewhere', 'bad'], ['photos deleted', 'bad'], ['photos gone', 'bad']),
      see: { story: 'stateless-services', step: 8 },
    },
    cron: {
      name: 'Reminder goroutine',
      right: true,
      verdict: 'best',
      title: 'Yes: work that runs once per server',
      why: [
        'Every server runs its own copy of the loop. With three servers, couples get three reminder emails; scale out to six and they get six. Scale in at 23:05 and the run on a removed server dies halfway, so some couples get none. The *number of servers* has started to change *what the system does*.',
        'Fix: run scheduled work in one place. Either a separate scheduled job (a cron job in your platform), or keep it in the app but let only one instance win a lock each night. Make the job idempotent too: record "reminder sent for gallery 812" so a retry never sends twice.',
      ],
      scene: cronScene(),
      values: v(['6 emails each', 'bad'], ['run dies midway', 'warn'], ['skipped or doubled', 'warn']),
      see: { story: 'stateless-services', step: 9 },
      go: {
        code: `conn, err := db.Conn(ctx) // an advisory lock belongs to one DB session
if err != nil {
	return err
}
defer conn.Close()

var won bool
err = conn.QueryRowContext(ctx, "SELECT pg_try_advisory_lock($1)", remindersLock).Scan(&won)
if err != nil || !won {
	return err // another instance is sending tonight's reminders
}
defer conn.ExecContext(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock($1)", remindersLock)
return sendReminders(ctx) // idempotent: skips galleries already reminded`,
        caption: 'One way to keep the loop in the app but run it on one instance a night. A platform cron job that runs the binary once is often simpler.',
        lesson: 'b2-ops-stateless-disposable',
      },
    },
    lcache: {
      name: 'In-memory price cache',
      right: false,
      verdict: 'ok',
      title: 'Fine: it can be rebuilt',
      why: [
        'It is state in memory, so it is a fair suspect. But it is a copy of data that lives in Postgres. A new server starts with an empty cache and fills it on the first few requests; a removed server loses nothing anyone needs.',
        'The test is not "does it live in memory?" but "is it the only copy?". Derived, rebuildable data is safe to keep per instance. Just accept that each copy may be up to five minutes stale, and that a fleet of cold caches after a big deploy sends a short burst of reads to the database.',
      ],
      scene: scene({ lcache: { state: 'new', tags: [tag('starts empty, refills', 'green', 'refresh')] } }),
      values: v(['cold for a minute', 'good'], ['nothing lost', 'good'], ['brief extra reads', 'good']),
      see: { story: 'caching', step: 4 },
    },
    db: {
      name: 'Postgres',
      right: false,
      verdict: 'bad',
      title: 'No: this is where state belongs',
      why: [
        'Every server reads and writes the same Postgres, so it does not care which server a request lands on. Moving state *into* shared stores like this one is the fix for the other suspects.',
        'Postgres has its own scaling limits, and its own single-point-of-failure question, but it does not stop the app servers from coming and going.',
      ],
      scene: scene({ db: { tags: [tag('shared', 'green', 'check')] } }, {}, [...flows(), { route: ['bdb'], rate: 0.6, back: true }, { route: ['cdb'], rate: 0.6, back: true }]),
      values: v(['works', 'good'], ['works', 'good'], ['works', 'good']),
      see: { story: 'stateless-services', step: 4 },
    },
    lb: {
      name: 'Load balancer',
      right: false,
      verdict: 'bad',
      title: 'No: it is what lets servers come and go',
      why: [
        'The balancer health-checks its pool. New servers join once they pass the check; leaving servers are drained (no new requests, a few seconds for in-flight ones) before they stop.',
        'It only becomes a problem when you make it remember users (sticky sessions). That is a symptom of the session problem, not a separate one.',
      ],
      scene: scene({ lb: { tags: [tag('health checks', 'green', 'heart')] } }),
      values: v(['adds them', 'good'], ['drains them', 'good'], ['rolls through', 'good']),
      see: { story: 'load-balancing', step: 5 },
    },
  },
  thinking: [
    'If this server vanished right now, what would be lost that exists nowhere else?',
    'If a brand-new server started now, what would it be missing that the old ones have?',
    'Is this the only copy, or a copy of something kept elsewhere (a cache)? Only-copies pin; copies do not.',
    'Does anything run once *per server* (loops, tickers, cron) when it should run once *per system*?',
  ],
  takeaway: 'A server can autoscale when it is **disposable**: nothing on it is the only copy, and nothing it runs depends on how many copies exist. Move sessions and files to shared stores, run scheduled work once, and keep only rebuildable caches in memory.',
}
