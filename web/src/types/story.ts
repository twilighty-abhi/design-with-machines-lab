/**
 * Stories: step-through system design stories told as animated scenes.
 *
 * A story is one idea (load balancing, sharding, a saga...) told in 7–12 steps. Every step
 * has a short text, an optional callout, a list of what changed, live metrics and a SCENE:
 * a small isometric diagram of boxes (entities), wires (links) and moving packets (flows).
 * Moving from one step to the next animates the scene: entities glide to new places, load
 * bars fill or drain, new entities fade in, packets keep flowing at the step's rates.
 *
 * Chapters give each story a shape: a problem shows something break, a solution or
 * technique fixes it, a case puts it under real pressure, a recap sums it up.
 *
 * Content lives in src/content/stories/<story-id>.ts, exporting `story`. Text is original
 * to this project. `node scripts/check-stories.ts` validates every story against this file.
 *
 * IMPORT RULE: `import type` only, explicit `.ts` extensions (Node loads these files).
 */
import type { Md } from './viz.ts'
import type { ThinkingGuide } from './content.ts'

export type StoryPartId =
  | 'thinking'
  | 'go-service'
  | 'foundations'
  | 'scaling'
  | 'data'
  | 'communication'
  | 'reliability'
  | 'architecture'
  | 'security'
  | 'shipping'
  | 'whole-systems'
  | 'engineering'

export type StoryLevel = 'beginner' | 'intermediate' | 'advanced'

/** setup: meet the system. problem: something hurts. solution / technique: a fix and how it
 *  works. tradeoff: what the fix costs. case: a realistic incident or scenario. insight: a
 *  surprising consequence. recap: summary step (usually last). */
export type StoryChapter = 'setup' | 'problem' | 'solution' | 'technique' | 'tradeoff' | 'case' | 'insight' | 'recap'

/** Status colours for tags. Never the only signal: a tag always has text. */
export type Tone = 'green' | 'red' | 'amber' | 'violet' | 'blue' | 'gray'

/** Small glyphs drawn inside tags and on entities. */
export type SceneIcon =
  | 'alert' | 'check' | 'clock' | 'hourglass' | 'layers' | 'lock' | 'unlock' | 'replay' | 'globe' | 'timer'
  | 'list' | 'hash' | 'activity' | 'key' | 'network' | 'database' | 'id' | 'gauge' | 'file' | 'users'
  | 'user' | 'shield' | 'server' | 'bug' | 'heart' | 'trend' | 'split' | 'merge' | 'search' | 'filter'
  | 'ban' | 'flag' | 'eye' | 'zap' | 'refresh' | 'undo' | 'bot' | 'go' | 'box' | 'cloud' | 'mail'

/**
 * What an entity is. Each kind has a fixed shape and colour family (docs/DESIGN.md) so a
 * learner recognises it in every story:
 *   people:      users (a crowd; `count` sets crowd size), user (one person), phone, browser
 *   edge:        dns, cdn, lb (load balancer), gateway (API gateway), firewall
 *   compute:     server, service (a named microservice), worker, function (serverless), job (batch)
 *   go runtime:  goroutine, channel (a buffered pipe; `count` = items queued, `capacity`),
 *                scheduler (Go scheduler / Ps), mutex
 *   data:        db (primary), replica, cache, shard, index, log (append-only log / WAL),
 *                storage (object storage / blobs), search (search index), kv (key-value store)
 *   messaging:   queue (`count` = depth), topic (pub/sub topic / stream partition), stream
 *   ops & sec:   monitor (metrics/logs/traces), auth (identity provider / auth service),
 *                vault (secrets manager), ci (build/deploy pipeline), registry (service discovery)
 *   layout:      region (a labelled floor area; set `w`,`h`), zone (dashed floor area; `w`,`h`),
 *                note (a free text card; use sparingly)
 */
export type EntityKind =
  | 'users' | 'user' | 'phone' | 'browser'
  | 'dns' | 'cdn' | 'lb' | 'gateway' | 'firewall'
  | 'server' | 'service' | 'worker' | 'function' | 'job'
  | 'goroutine' | 'channel' | 'scheduler' | 'mutex'
  | 'db' | 'replica' | 'cache' | 'shard' | 'index' | 'log' | 'storage' | 'search' | 'kv'
  | 'queue' | 'topic' | 'stream'
  | 'monitor' | 'auth' | 'vault' | 'ci' | 'registry'
  | 'region' | 'zone' | 'note'

/**
 * Health/state of an entity, shown with shape + text, not colour alone:
 *   ok (default) · hot (overloaded: red heat, shaking load bar) · down (crashed: greyed, ✕)
 *   off (switched off / standby: hollow) · new (just added this step: brief highlight)
 *   ghost (where something used to be or will be: dotted outline) · slow (amber, clock glyph)
 */
export type EntityState = 'ok' | 'hot' | 'down' | 'off' | 'new' | 'ghost' | 'slow'

export interface SceneTag {
  text: string
  tone?: Tone
  icon?: SceneIcon
}

/**
 * One thing in the scene. Coordinates are on a flat board in grid units:
 * x grows to the right, y grows DOWN the page (towards the viewer). The board is drawn
 * isometrically and the camera fits whatever is on it, so only relative positions matter.
 * Keep entities at least 3 units apart; a typical scene spans x −10..10, y −8..8.
 * Keep an entity's id (its key in `entities`) the same across steps so it animates
 * (moves, fills, changes state) instead of popping.
 */
export interface SceneEntity {
  kind: EntityKind
  x: number
  y: number
  /** Short name under the entity, e.g. "Server A", "orders db". ≤ 22 chars. */
  label?: string
  /** A second, quieter line, e.g. "8 vCPU", "us-east". ≤ 24 chars. */
  sub?: string
  /** Utilisation 0..1, drawn as a bar that fills (and turns hot above ~0.85). */
  load?: number
  state?: EntityState
  /** Up to 3 small pills above the entity: "least connections", "lag 4 s"... */
  tags?: SceneTag[]
  /** users: crowd size shown (1–12). queue/channel: items waiting. */
  count?: number
  /** channel/queue: capacity (slots drawn). */
  capacity?: number
  /** region/zone: size in grid units (x,y is the CENTRE of the area, like every other entity). */
  w?: number
  h?: number
  /** A Go identifier shown in mono on the entity, e.g. "http.Server", "chan Job", "sync.Mutex". */
  go?: string
}

export type LinkStyle = 'solid' | 'dashed' | 'off' | 'cut' | 'beat'

/**
 * A wire between two entities, drawn as an orthogonal path on the board.
 * `via` adds waypoints (board coords) when the default route would cross something.
 * style: solid (default) · dashed (async / optional) · off (disabled, faint) · cut (broken link /
 * network partition: drawn with a gap and ✕) · beat (heartbeat: pulses).
 */
export interface SceneLink {
  from: string
  to: string
  via?: [number, number][]
  style?: LinkStyle
  label?: string
  /** 0..1: share of packets on this link that fail (drop with a red burst). */
  fail?: number
}

/**
 * Packet kinds. Each has a fixed look:
 *   req (small filled pill) · res (outlined pill, travels back) · heavy (big square: expensive work)
 *   slow (amber, crawls) · write (indigo diamond: a write / replication / log entry) · msg (envelope:
 *   a queued message or event) · ping (tiny ring: health check / heartbeat) · fail (red, bursts)
 *   retry (dashed pill) · mine (highlighted: "the request we are following") · poison (a message
 *   that always fails)
 */
export type PacketKind = 'req' | 'res' | 'heavy' | 'slow' | 'write' | 'msg' | 'ping' | 'fail' | 'retry' | 'mine' | 'poison'

/**
 * A stream of packets travelling along consecutive links.
 * route: link ids in travel order. An inner array is a FORK: each packet takes one of
 * those links (chosen by `pick`). Every link in the route must continue from where the
 * previous one ended (either end of the link may be the start; packets follow the link
 * from whichever end they arrive at).
 *   e.g. route: ['users-lb', ['lb-a', 'lb-b', 'lb-c']], pick: 'rr'
 */
export interface SceneFlow {
  route: (string | string[])[]
  /** How forks choose. rr: in turn. weights: by `weights` (same order as the fork). random: evenly. */
  pick?: 'rr' | 'weights' | 'random'
  weights?: number[]
  /** Packets per second (0.2–8 reads well). */
  rate: number
  kind?: PacketKind
  /** Cycles kinds packet by packet, e.g. ['req', 'req', 'heavy']. Overrides `kind`. */
  pattern?: PacketKind[]
  /** After arriving, a `res` packet travels the same path back. */
  back?: boolean
  /** ping/heartbeat style: go to the end and return as the same kind. */
  bounce?: boolean
  /** Travel speed multiplier (default 1; 0.4 = slow, 2 = fast). */
  speed?: number
}

export interface Scene {
  entities: Record<string, SceneEntity>
  links?: Record<string, SceneLink>
  flows?: SceneFlow[]
}

/** Go connection for a step: a short excerpt (not run) and the lesson that runs it for real. */
export interface StoryGo {
  /** gofmt-formatted Go. A complete file or a fragment of declarations/statements. ≤ 25 lines. */
  code: string
  /** One or two sentences on what the excerpt shows. */
  caption: Md
  /** A Go or system design lesson id where the learner runs this idea with real Go. */
  lesson?: string
}

export interface StoryStep {
  /** 1–2 word label for the step rail, e.g. "Hot spot", "Add an LB". */
  short: string
  chapter: StoryChapter
  title: string
  /** 1–3 short paragraphs. Md supports `code`, **bold**, *italic*. Plain words, short sentences. */
  body: Md[]
  callout?: { kind: 'tip' | 'insight' | 'warn'; text: Md }
  /** What changed since the previous step: "+ added", "− removed", "~ changed". ≤ 5 lines. */
  changes?: string[]
  /** Values for the story's metrics (by metric id). Numbers are formatted with the metric's unit. */
  metrics?: Record<string, number | string>
  scene: Scene
  go?: StoryGo
  /**
   * Predict-before-you-look: a question shown before the step's text is revealed, e.g.
   * "Which server gets the next request?". The learner thinks, then continues. Use on 2–4 steps.
   */
  predict?: { question: string; hint?: string }
}

export interface StoryMetric {
  id: string
  label: string
  /** ms → "90 ms" / "1.2 s"; pct → "12%"; rps → "6k/s"; usd → "$14.4k"; bytes → "3.2 GB"; count → "200k"; none: shown as is. */
  unit?: 'ms' | 'pct' | 'rps' | 'usd' | 'bytes' | 'count' | 'none'
  /** Which direction is good; colours the change arrow (with ▲/▼ glyph, not colour alone). */
  good?: 'low' | 'high'
}

export interface Story {
  id: string
  part: StoryPartId
  title: string
  /** One sentence shown on the card and under the title. */
  summary: string
  minutes: number
  level: StoryLevel
  /** 2–5 live numbers shown above the scene. */
  metrics: StoryMetric[]
  /** Packet kinds used in this story, with optional custom labels for the legend. */
  legend: (PacketKind | { kind: PacketKind; label: string })[]
  /** What the learner will understand, each pointing at the step (0-based) that teaches it. */
  goals: { text: string; step: number }[]
  steps: StoryStep[]
  /** Lessons (by id) that go deeper and run the idea in real Go. 2–6 ids. */
  lessons: string[]
  /** One paragraph: how this idea shows up when you write Go. */
  goTakeaway: Md
  /** What the scene simplifies (numbers are illustrative, timings are slowed down...). */
  modelNote: string
  /** Think like an engineer: the mental model and reasoning habits behind this story. */
  thinking?: ThinkingGuide
}

export interface StoryPart {
  id: StoryPartId
  title: string
  blurb: string
}

/** The slim, always-available listing used by the Stories page and search (no steps). */
export interface StoryEntry {
  id: string
  part: StoryPartId
  title: string
  summary: string
  level: StoryLevel
  minutes: number
}
