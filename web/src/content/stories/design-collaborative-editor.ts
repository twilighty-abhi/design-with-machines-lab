import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Editors on the left, a gateway, one session owner per document, then durable storage.
const base: Record<string, SceneEntity> = {
  alice: { kind: 'browser', x: -17, y: -6, label: 'Alice', sub: 'typing' },
  bob: { kind: 'browser', x: -18.5, y: 0.5, label: 'Bob', sub: 'typing' },
  carol: { kind: 'phone', x: -17, y: 8, label: 'Carol', sub: 'on a train' },
  gw: { kind: 'gateway', x: -6, y: -1, label: 'WebSocket gateway', sub: 'holds connections', go: 'http.Server', load: 0.4 },
  router: { kind: 'registry', x: -8, y: -8, label: 'doc → owner', sub: 'leases per document' },
  presence: { kind: 'kv', x: 0, y: -9, label: 'presence', sub: 'cursors, TTL 30 s' },
  docsvc: { kind: 'service', x: 1.5, y: -1.5, label: 'doc session', sub: 'one owner per doc', go: 'goroutine per doc', load: 0.4 },
  oplog: { kind: 'log', x: 10.5, y: -8.5, label: 'op log', sub: 'append-only, per doc' },
  snap: { kind: 'storage', x: 13.5, y: -2.5, label: 'snapshots', sub: 'doc at revision N' },
  auth: { kind: 'auth', x: 6, y: 5, label: 'permissions', sub: 'owner, editor, viewer' },
}

const allLinks: Record<string, SceneLink> = {
  ag: { from: 'alice', to: 'gw', label: 'WebSocket' },
  bg: { from: 'bob', to: 'gw', label: 'WebSocket' },
  cg: { from: 'carol', to: 'gw' },
  gr: { from: 'gw', to: 'router' },
  gp: { from: 'gw', to: 'presence', via: [[-5, -1], [-5, -9]] },
  gd: { from: 'gw', to: 'docsvc' },
  dl: { from: 'docsvc', to: 'oplog' },
  dsn: { from: 'docsvc', to: 'snap', label: 'save whole doc' },
  ls: { from: 'oplog', to: 'snap', style: 'dashed', label: 'compact' },
  da: { from: 'docsvc', to: 'auth' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const core = ['alice', 'bob', 'gw', 'docsvc', 'oplog']
const coreLinks = ['ag', 'bg', 'gd', 'dl']
/** Alice and Bob send ops; the session logs them and broadcasts back to both. */
const edits = (rate = 1.2) => [
  { route: ['ag', 'gd', 'dl'], kind: 'write' as const, rate },
  { route: ['bg', 'gd', 'dl'], kind: 'write' as const, rate: rate * 0.8 },
  { route: ['gd', 'bg'], kind: 'msg' as const, rate },
  { route: ['gd', 'ag'], kind: 'msg' as const, rate: rate * 0.8 },
]

export const story: Story = {
  id: 'design-collaborative-editor',
  part: 'whole-systems',
  title: 'Design a Collaborative Editor',
  summary: 'Many people typing in one document: operational transforms versus CRDTs, presence, cursors and offline edits.',
  minutes: 13,
  level: 'advanced',
  metrics: [
    { id: 'ack', label: 'Edit ack p99', unit: 'ms', good: 'low' },
    { id: 'lost', label: 'Lost edits / day', unit: 'count', good: 'low' },
    { id: 'ops', label: 'Ops at the server', unit: 'rps' },
  ],
  legend: [
    { kind: 'write', label: 'edit operation' },
    { kind: 'msg', label: 'broadcast op' },
    { kind: 'ping', label: 'cursor / presence' },
    { kind: 'heavy', label: 'whole document' },
    { kind: 'retry', label: 'resent after reconnect' },
    { kind: 'req', label: 'load / check' },
    'res',
    'fail',
  ],
  goals: [
    { text: 'Turn "Google Docs-style editing" into requirements and numbers', step: 1 },
    { text: 'Why whole-document saves and raw positions both lose edits', step: 3 },
    { text: 'Operational transformation with a central server ordering ops', step: 4 },
    { text: 'One owner per document: order without distributed locks', step: 5 },
    { text: 'Sequence CRDTs: stable ids instead of positions', step: 6 },
    { text: 'Presence and cursors as a separate, lossy channel', step: 8 },
    { text: 'Offline edits, snapshots plus an op log, and permissions', step: 9 },
    { text: 'Running it: leases, reconnect storms and divergence checks', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: many people, one document',
      body: [
        'A team wiki wants live co-editing: several people type in the same document and see each other\'s changes and cursors as they happen.',
        '**Must do:** edit text together, show who is here and where their cursor is, keep editing offline and merge on reconnect, keep version history, and share as owner, editor, commenter or viewer. **Must be:** typing never waits for the network; others see an edit within about 200 ms; every copy **converges** to the same text; and no acknowledged edit is ever lost.',
      ],
      callout: { kind: 'tip', text: 'Convergence is the invariant everything else serves: after all edits arrive, every replica must hold exactly the same document.' },
      scene: {
        entities: ents(['alice', 'bob', 'docsvc'], { docsvc: { label: 'editor backend', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: { ad: { from: 'alice', to: 'docsvc' }, bd: { from: 'bob', to: 'docsvc' } },
        flows: [{ route: ['ad'], kind: 'write', rate: 1.2 }, { route: ['bd'], kind: 'write', rate: 1 }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        'Say 5 million daily users and **1 million documents open** at peak. Most have one or two editors; a few, like an all-hands agenda, have a hundred editors and thousands of viewers. About 100,000 people are typing at any moment, at around 5 keystrokes a second: **500,000 operations a second** at the servers if each keystroke is sent alone.',
        'Clients batch keystrokes every 50–100 ms, which cuts messages several times over. At ~100 bytes per op with metadata the op log grows by tens of MB a second, terabytes a day before compaction. Documents themselves are small: tens of KB of text.',
      ],
      callout: { kind: 'insight', text: 'The load is millions of tiny, ordered writes spread over a million small, independent documents. That shape says: partition by document, and keep each document\'s ordering on one machine.' },
      changes: ['+ ~1M open docs at peak', '+ ~100k typists, ~500k ops/s raw', '+ Batching every 50–100 ms', '+ Op log: TBs/day before compaction'],
      metrics: { ops: 500000 },
      scene: {
        entities: ents(['alice', 'bob', 'docsvc'], {
          alice: { tags: [{ text: '5 keys/s', icon: 'trend' }] },
          docsvc: { label: 'editor backend', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '1M open docs', icon: 'file' }] },
        }),
        links: { ad: { from: 'alice', to: 'docsvc' }, bd: { from: 'bob', to: 'docsvc' } },
        flows: [{ route: ['ad'], kind: 'write', rate: 3 }, { route: ['bd'], kind: 'write', rate: 2.5 }],
      },
    },
    {
      short: 'Save all',
      chapter: 'problem',
      title: 'First draft: save the whole document',
      predict: {
        question: 'Alice and Bob both open version 7. Alice adds a paragraph and saves; a second later Bob fixes a typo and saves the whole document. What happens to Alice\'s paragraph?',
        hint: 'Bob\'s copy never contained it.',
      },
      body: [
        'The simplest design: each client sends the full text on save and the server stores the latest one. With two people that is **last write wins**, and Bob\'s save silently erases Alice\'s paragraph.',
        'Locking the document while one person edits prevents the loss but kills the product, and versioned saves that reject stale writes push conflicts onto users ten times a minute. We need to send *what changed*, not *what it looks like now*.',
      ],
      callout: { kind: 'warn', text: 'Last-write-wins on a whole document is data loss with a timestamp on it.' },
      changes: ['+ Clients save the whole text', '+ Server keeps the newest copy', '~ Concurrent saves erase each other'],
      metrics: { ack: 300, lost: 4000, ops: 2000 },
      scene: {
        entities: ents(['alice', 'bob', 'gw', 'docsvc', 'snap'], {
          docsvc: { state: 'new' },
          snap: { label: 'documents', sub: 'latest full text', state: 'new', tags: [{ text: 'Alice\'s edit gone', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['ag', 'bg', 'gd', 'dsn']),
        flows: [{ route: ['ag', 'gd', 'dsn'], kind: 'heavy', rate: 0.6 }, { route: ['bg', 'gd', 'dsn'], kind: 'heavy', rate: 0.6 }],
      },
    },
    {
      short: 'Positions',
      chapter: 'problem',
      title: 'Send operations? Positions shift under you',
      body: [
        'Send small operations instead: `insert("X", at 1)`, `delete(at 2)`. Each client applies its own op at once (so typing never waits) and the others apply it when it arrives. The catch is that **positions are only true in the document where the op was made**.',
        'Start from `abc`. Alice inserts `X` at 1, giving `aXbc`. At the same moment Bob deletes position 2 (the `c`), giving `ab`. Alice now applies Bob\'s `delete(2)` to `aXbc` and removes the `b`: `aXc`. Bob applies Alice\'s insert to `ab`: `aXb`. Two screens, two different documents, and neither user knows.',
      ],
      callout: { kind: 'insight', text: 'Concurrent operations do not commute when they refer to positions. Every collaborative editor is a way of fixing exactly this.' },
      changes: ['~ Whole text → small operations', '+ Local echo: apply own op at once', '~ Raw positions applied in different orders', '~ Alice: aXc, Bob: aXb (diverged)'],
      metrics: { ack: 80, lost: 900, ops: 500000 },
      scene: {
        entities: ents(['alice', 'bob', 'gw', 'docsvc'], {
          alice: { tags: [{ text: 'aXc', tone: 'red', icon: 'alert' }] },
          bob: { tags: [{ text: 'aXb', tone: 'red', icon: 'alert' }] },
          docsvc: { label: 'relay', sub: 'forwards ops as-is' },
        }),
        links: links(['ag', 'bg', 'gd']),
        flows: [{ route: ['ag', 'gd'], kind: 'write', rate: 1 }, { route: ['gd', 'bg'], kind: 'msg', rate: 1 }, { route: ['bg', 'gd'], kind: 'write', rate: 1 }, { route: ['gd', 'ag'], kind: 'fail', rate: 0.8 }],
      },
    },
    {
      short: 'OT',
      chapter: 'technique',
      title: 'Operational transformation, with the server keeping order',
      body: [
        '**Operational transformation (OT)** rewrites an incoming op so it means the same thing after the ops it did not know about. Bob\'s `delete(2)` arriving after Alice\'s `insert(at 1)` becomes `delete(3)`, because one character was inserted before it. Apply that to `aXbc` and both sides reach `aXb`.',
        'Getting OT right among many peers is notoriously hard, so practical systems (in the style of the Jupiter system and Google Wave) let a **central server pick one order**. The server numbers every accepted op with a revision. A client sends its op with the revision it was based on; the server transforms it against every op accepted since, applies it, stores it, and broadcasts it. Each client keeps at most one op in flight plus a buffer of newer local edits, and transforms incoming ops past them.',
      ],
      callout: { kind: 'tip', text: 'Google Docs is widely described as using OT with a central server. The server is what makes the transform rules small enough to get right.' },
      changes: ['+ Server assigns revision numbers', '+ Ops carry their base revision', '+ Transform against ops since base', '+ One op in flight per client', '~ Both clients converge to aXb'],
      metrics: { ack: 80, lost: 0, ops: 500000 },
      scene: {
        entities: ents(core, {
          alice: { tags: [{ text: 'aXb', tone: 'green', icon: 'check' }] },
          bob: { tags: [{ text: 'aXb', tone: 'green', icon: 'check' }] },
          docsvc: { label: 'OT server', sub: 'orders + transforms', tags: [{ text: 'rev 1,042', icon: 'list' }] },
          oplog: { state: 'new' },
        }),
        links: links(coreLinks),
        flows: edits(1.2),
      },
      go: {
        code: `type Op struct {
	Kind string // "ins" or "del"
	Pos  int    // in runes
	Text string // inserted text, for "ins"
	Site int    // tie-break for inserts at the same spot
}

// Transform rewrites a to apply after b, which the server accepted first.
func Transform(a, b Op) Op {
	switch b.Kind {
	case "ins":
		tie := b.Pos == a.Pos && (a.Kind == "del" || b.Site < a.Site)
		if b.Pos < a.Pos || tie {
			a.Pos += utf8.RuneCountInString(b.Text) // text landed before ours
		}
	case "del":
		if b.Pos < a.Pos {
			a.Pos-- // a character before ours is gone
		}
	}
	return a
}`,
        caption: 'The core of OT for plain text. A real implementation also turns a second delete of the same character into a no-op, and handles ranges, formatting and undo: that is where the difficulty lives.',
        lesson: 'b4-cons-eventual-crdts',
      },
    },
    {
      short: 'One owner',
      chapter: 'technique',
      title: 'One owner per document',
      body: [
        'The server-side order needs one place that decides it. Route every op for a document to a single **doc session** that owns it: a lookup service maps `doc id → session server`, backed by a lease in a coordination service such as etcd. Inside that server, one goroutine owns the document\'s state and reads ops from a channel, so ordering needs no locks and no distributed consensus per keystroke.',
        'The session appends each op to the **op log** before acknowledging it. An ack therefore means "durable and ordered", and a client that never sees one simply resends. A million open documents spread over many session servers, and an idle document is unloaded after a few minutes.',
      ],
      callout: { kind: 'insight', text: 'Single writer per key is the cheapest consistency there is. Partition so that the thing that needs ordering, one document, lives in one place.' },
      changes: ['+ doc → owner lookup with leases', '+ One goroutine owns each open doc', '+ Append to op log before ack', '+ Idle docs unloaded'],
      metrics: { ack: 70, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router'], {
          router: { state: 'new', tags: [{ text: 'doc 81 → session-4', icon: 'key' }] },
          docsvc: { tags: [{ text: 'chan Op', icon: 'go' }] },
        }),
        links: links([...coreLinks, 'gr']),
        flows: [...edits(1.2), { route: ['gr'], rate: 0.4, back: true }],
      },
      go: {
        code: `// run owns one open document: ops are applied in channel order,
// so nothing else touches d.text and no lock is needed.
func (d *Doc) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case sub := <-d.submit:
			op := sub.Op
			for _, past := range d.history[sub.BaseRev-d.firstRev:] {
				op = Transform(op, past)
			}
			if err := d.log.Append(ctx, d.rev+1, op); err != nil {
				sub.reply <- Ack{Err: err} // not durable: the client resends
				continue
			}
			d.text = apply(d.text, op)
			d.rev++
			d.history = append(d.history, op)
			sub.reply <- Ack{Rev: d.rev}
			d.broadcast(op, sub.ClientID)
		}
	}
}`,
        caption: '"Share memory by communicating": the channel serialises edits. `history` holds ops since the last snapshot (`firstRev`); the log append comes before the ack, so an acknowledged edit survives a crash.',
        lesson: 'l4-csp-philosophy',
      },
    },
    {
      short: 'CRDT',
      chapter: 'technique',
      title: 'The other road: sequence CRDTs',
      predict: {
        question: 'With a CRDT, Alice and Bob both type at the same spot while disconnected. When their edits meet, whose text comes first, and who decides?',
        hint: 'There is no server to ask. The rule must give every replica the same answer on its own.',
      },
      body: [
        'A **CRDT** (conflict-free replicated data type) avoids positions altogether. Every character gets a unique, permanent id, such as (site, counter), and an insert says "put this *after character `a:7`*" rather than "at position 3". When two inserts name the same anchor, a fixed rule on their ids orders them, the same on every replica. Deletes mark a character as a **tombstone** instead of removing it, so later ops that point at it still make sense.',
        'Because every op means the same thing in any order, replicas can merge in any order, peer to peer or after days offline, and still converge, with no server transforms. The price is metadata: ids for every character and tombstones that pile up, which mature libraries such as Yjs and Automerge compress heavily. Clearing tombstones safely needs to know every replica has seen the delete. Early sequence CRDTs could also interleave two people\'s concurrent typing character by character; newer designs avoid that.',
      ],
      callout: { kind: 'insight', text: 'OT makes positions right by rewriting ops. CRDTs make positions irrelevant by naming every character.' },
      changes: ['+ Unique id per character', '+ Inserts anchored to an id', '+ Deletes leave tombstones', '~ Merge in any order, no transforms'],
      metrics: { ack: 70, lost: 0, ops: 500000 },
      scene: {
        entities: ents(core, {
          alice: { tags: [{ text: 'after a:7 → "Hi"', icon: 'id' }] },
          bob: { tags: [{ text: 'after a:7 → "Yo"', icon: 'id' }] },
          docsvc: { label: 'sync relay', sub: 'merges, no transforms', tags: [{ text: 'tombstones: 12%', tone: 'amber', icon: 'layers' }] },
        }),
        links: links(coreLinks),
        flows: edits(1),
      },
    },
    {
      short: 'OT vs CRDT',
      chapter: 'tradeoff',
      title: 'Choosing: OT or CRDT?',
      body: [
        '| | OT with a server | Sequence CRDT |\n|---|---|---|\n| Needs a central server | yes, it orders ops | no; one is still handy for storage and auth |\n| Offline and peer to peer | limited; long offline means long transforms | natural |\n| Memory per document | the text | text plus ids and tombstones |\n| Hard part | transform rules for every op pair | metadata size and garbage collection |',
        'Both are proven in production. If every edit already passes through your servers and offline is rare, OT with a central order is simple and compact. If offline-first or peer-to-peer sync matters, a CRDT library saves you from writing a transform engine. Either way, keep the server as the place that stores, authorises and fans out ops. The rest of this design works for both.',
      ],
      callout: { kind: 'tip', text: 'Do not write your own CRDT or OT engine for rich text unless it is your product. Use a well-tested library and spend your effort on the system around it.' },
      changes: ['~ Pick OT for server-centric editing', '~ Pick CRDT for offline / peer to peer', '+ Server still stores, authorises, fans out'],
      metrics: { ack: 70, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router']),
        links: links([...coreLinks, 'gr']),
        flows: edits(1),
      },
    },
    {
      short: 'Presence',
      chapter: 'technique',
      title: 'Presence and cursors: fast, lossy, separate',
      body: [
        'Cursors and "who is here" change many times a second and are worthless a moment later. Keep them **out of the op log**: a separate channel through the gateway, with each user\'s latest position kept in a presence store with a TTL so people who close the laptop disappear in seconds.',
        'Coalesce, do not queue: the server keeps only the latest cursor per user and broadcasts about 10 times a second, so a slow client skips old positions instead of falling behind. Anchor a cursor to a character id or transform it through incoming ops, or it will jump when someone types above it. For a doc with thousands of viewers, show a count and a few avatars rather than every cursor.',
      ],
      callout: { kind: 'tip', text: 'Ask of every piece of state: must it survive, and must it arrive in order? Edits: yes and yes. Cursors: no and no.' },
      changes: ['+ Presence store, TTL 30 s', '+ Separate cursor channel', '+ Latest-wins, ~10 broadcasts/s', '+ Cursors anchored to characters'],
      metrics: { ack: 70, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'presence'], {
          presence: { state: 'new', tags: [{ text: 'latest only', icon: 'eye' }] },
        }),
        links: links([...coreLinks, 'gr', 'gp']),
        flows: [...edits(1), { route: ['gp'], kind: 'ping', bounce: true, rate: 2 }],
      },
      go: {
        code: `// presenceLoop keeps only the newest cursor per user and flushes
// about ten times a second; old positions are dropped, not queued.
func (d *Doc) presenceLoop(ctx context.Context, in <-chan Cursor) {
	latest := make(map[string]Cursor)
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case c := <-in:
			latest[c.UserID] = c // overwrite: only the newest matters
		case <-tick.C:
			if len(latest) > 0 {
				d.broadcastPresence(latest)
				latest = make(map[string]Cursor)
			}
		}
	}
}`,
        caption: 'A map plus a `time.Ticker` turns a flood of cursor moves into a steady, bounded stream. Compare with the edit loop, where every op must be kept and ordered.',
        lesson: 'l5-websocket-hub',
      },
    },
    {
      short: 'Offline',
      chapter: 'case',
      title: 'Case: forty minutes offline on a train',
      predict: {
        question: 'Carol edits offline for 40 minutes while 2,000 ops land on the server. She reconnects. What must the server know to merge her edits correctly?',
        hint: 'Her ops were made against one specific revision.',
      },
      body: [
        'Carol\'s client keeps editing locally and queues her ops, each tagged with the last revision she saw (rev 9,120) and a unique id (client id + sequence number). On reconnect it resends the queue. With OT the server transforms each of her ops past the 2,000 it accepted since 9,120; with a CRDT the ops merge directly. Ops the server already has (same id) are skipped, so resending is safe.',
        'Convergence is not the same as meaning. If Carol and Bob both rewrote the same sentence, the merged text contains both rewrites side by side. Highlight regions changed by both sides after a long offline merge so a human can tidy up. Set a limit too: if Carol\'s base revision is older than the history kept, fall back to a three-way merge with her copy shown as a suggestion, instead of guessing.',
      ],
      callout: { kind: 'warn', text: 'Every op needs a unique id. Reconnects resend, and without dedupe a flaky train ride types the same paragraph twice.' },
      changes: ['+ Offline queue of ops with base rev', '+ Op ids: client id + sequence', '+ Server skips already-seen op ids', '+ Highlight overlapping edits'],
      metrics: { ack: 70, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'presence', 'carol'], {
          carol: { state: 'new', tags: [{ text: '37 ops queued @ rev 9,120', icon: 'hourglass' }] },
          docsvc: { tags: [{ text: 'skip seen op ids', icon: 'filter' }] },
        }),
        links: links([...coreLinks, 'gr', 'gp', 'cg']),
        flows: [...edits(0.8), { route: ['cg', 'gd', 'dl'], kind: 'retry', rate: 1.5 }],
      },
    },
    {
      short: 'Snapshots',
      chapter: 'technique',
      title: 'Snapshots plus an op log',
      body: [
        'A busy document collects millions of ops, and replaying them all on open would take seconds. So the session writes a **snapshot** (the full document at revision N) every few hundred ops or few minutes. Opening a document loads the latest snapshot and replays only the ops after it.',
        'The log is the source of truth and the snapshots are a cache of it, which gives version history almost for free: "restore Tuesday 15:00" is the snapshot before that time plus the ops up to it. Old ops can be compacted into coarser versions after a retention period. Replicate the log across zones before acking, because an acked op must survive losing a machine.',
      ],
      callout: { kind: 'insight', text: 'This is event sourcing: state is a fold over the log, and snapshots are checkpoints that make the fold fast.' },
      changes: ['+ Snapshot every ~500 ops or 5 min', '+ Open = snapshot + tail of log', '+ Version history from snapshots', '+ Log replicated before ack'],
      metrics: { ack: 75, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'presence', 'snap'], {
          snap: { state: 'new', tags: [{ text: 'rev 9,000', icon: 'file' }] },
          oplog: { tags: [{ text: '+ 142 ops after', icon: 'list' }] },
        }),
        links: links([...coreLinks, 'gr', 'gp', 'ls']),
        flows: [...edits(1), { route: ['ls'], kind: 'heavy', rate: 0.3 }],
      },
    },
    {
      short: 'Permissions',
      chapter: 'technique',
      title: 'Permissions: checked on connect and on every op',
      body: [
        'Sharing gives roles per document: owner, editor, commenter, viewer, plus link sharing. On connect the session checks the user\'s role with the permissions service; viewers receive the op stream but any op they send is rejected **by the server**, never just hidden by the client\'s UI.',
        'Roles change while people are connected. When an owner removes Bob, the permissions service publishes the change; the session downgrades or closes Bob\'s connection within seconds instead of waiting for his token to expire. Validate every op as untrusted input: positions within the document, a maximum op and document size, and a rate limit per user so one script cannot flood a shared document.',
      ],
      callout: { kind: 'warn', text: 'A live connection is a long-lived authorisation. Decide how fast a revoked user must lose access, and build the push that makes it true.' },
      changes: ['+ Role check on connect', '+ Server rejects ops from viewers', '+ Revocation pushed to live sessions', '+ Op validation and per-user limits'],
      metrics: { ack: 75, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'snap', 'auth'], {
          auth: { state: 'new', tags: [{ text: 'Bob: editor → viewer', tone: 'amber', icon: 'lock' }] },
          bob: { sub: 'now a viewer' },
        }),
        links: links([...coreLinks, 'gr', 'ls', 'da']),
        flows: [
          { route: ['ag', 'gd', 'dl'], kind: 'write', rate: 1.2 },
          { route: ['gd', 'bg'], kind: 'msg', rate: 1.2 },
          { route: ['bg', 'gd'], kind: 'fail', rate: 0.5 },
          { route: ['da'], rate: 0.4, back: true },
        ],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: failover, deploys and divergence checks',
      body: [
        '**Owner failover.** If a session server dies, its leases expire and other servers pick up its documents from snapshot plus log. A server that was only *slow* may still think it owns a doc, so each lease carries an increasing epoch (a fencing token) and the log rejects appends from an older epoch. Two owners can never both write.',
        '**Deploys.** Each session server holds thousands of live connections. Drain it: stop taking new documents, hand off its docs, and ask clients to reconnect with random jitter, resuming from their last acked revision. Without jitter, a deploy becomes a reconnect storm that hits the router and log all at once.',
        '**Watch:** edit ack p99, ops per second per document (hot docs), reconnect rate, log append latency and snapshot age. Have clients send a periodic checksum of their text at a revision; any mismatch with the server is a convergence bug, which no error rate would ever show.',
      ],
      callout: { kind: 'tip', text: 'Test convergence with randomised tests: generate concurrent edits, deliver them in shuffled orders, and assert every replica ends identical.' },
      changes: ['+ Leases with fencing epochs', '+ Drain + jittered reconnects on deploy', '+ Client checksums detect divergence', '+ Alerts: ack p99, hot docs, reconnects'],
      metrics: { ack: 75, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'presence', 'snap', 'auth'], {
          router: { tags: [{ text: 'lease epoch 18', icon: 'key' }] },
          oplog: { tags: [{ text: 'rejects epoch < 18', icon: 'shield' }] },
          docsvc: { tags: [{ text: 'checksums match', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'gr', 'gp', 'ls', 'da']),
        flows: [...edits(1), { route: ['gr'], kind: 'ping', bounce: true, rate: 0.5 }, { route: ['gp'], kind: 'ping', bounce: true, rate: 1 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished editor',
      body: [
        'Numbers first: millions of tiny ordered writes over a million small documents, so partition by document. Whole-document saves and raw positions both lose edits. OT with a central server, or a sequence CRDT with ids and tombstones, makes every replica converge. One owner per document orders and logs ops before acking; presence travels on a separate, lossy, latest-wins channel; offline ops carry a base revision and a unique id; snapshots plus the op log give fast loads and history; permissions are enforced on every op and revoked live; fencing epochs, drained deploys and client checksums keep it correct in production.',
        'For the transport underneath all of this, read **Real-time Updates**.',
      ],
      metrics: { ack: 75, lost: 0, ops: 500000 },
      scene: {
        entities: ents([...core, 'router', 'presence', 'snap', 'auth', 'carol']),
        links: links([...coreLinks, 'gr', 'gp', 'ls', 'da', 'cg']),
        flows: [...edits(1), { route: ['gp'], kind: 'ping', bounce: true, rate: 1 }, { route: ['cg', 'gd'], kind: 'write', rate: 0.5 }],
      },
    },
  ],
  lessons: ['b4-cons-eventual-crdts', 'b4-fund-time-clocks', 'l5-websockets', 'l5-websocket-hub', 'l4-csp-philosophy', 'l5-authz'],
  goTakeaway:
    'A Go collaboration server maps naturally onto goroutines: each WebSocket connection has a reader and a writer goroutine, and each open document has one goroutine that owns its text, revision and history, fed by a `chan` of submitted ops. Ordering comes from that single owner rather than from a `sync.Mutex` across servers. Presence is a separate loop with a map and a `time.Ticker` that keeps only the latest cursor per user. The op log append takes a `context` with a deadline and happens before the ack, op ids make resends idempotent, and `testing` with randomised concurrent edits (plus `testing/synctest` for timing) checks the one property that matters: every replica converges.',
  thinking: {
    model: 'Collaborative editing is replication where every user is a replica that accepts writes. Name the invariant (all copies converge, no acked edit is lost) and then choose how ops stay meaningful when they arrive in different orders.',
    questions: [
      'Which state must be durable and ordered (edits), and which may be lost or reordered (cursors)?',
      'What does an operation refer to: positions that shift, or ids that never change?',
      'Who decides the order of concurrent edits: a server, or a rule every replica applies alike?',
      'What happens when a client comes back after hours offline?',
      'How fast must a revoked user lose access to a live document?',
      'How would we even notice if two replicas diverged?',
    ],
    approach: [
      'State the invariants: local typing never waits, replicas converge, acked edits survive.',
      'Estimate open documents, editors per document and ops per second; partition by document.',
      'Choose OT with a central order or a sequence CRDT, based on offline and peer-to-peer needs.',
      'Give each document one owner that logs ops before acking; snapshot to keep loads fast.',
      'Split presence onto a lossy latest-wins channel; give every op a unique id for safe resends.',
      'Add permissions on every op, fencing for owner failover, and convergence checks in tests and production.',
    ],
    rulesOfThumb: [
      'Send operations, not whole documents.',
      'One writer per document gives you order without distributed locks.',
      'Ack only after the op is durable; make resends safe with op ids.',
      'Never put cursors or presence in the durable log.',
    ],
    misconceptions: [
      { myth: 'If every client receives every operation, all copies end up the same.', reality: 'Operations that refer to positions give different results in different orders. You need transformation or position-free ids to converge.' },
      { myth: 'CRDTs make conflicts disappear.', reality: 'They guarantee every replica ends with the same text. Two people rewriting the same sentence still produce a merged result a human may need to fix.' },
    ],
    models: ['invariants-first', 'one-owner-per-resource', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: user counts, op rates, latencies and lost-edit counts are illustrative round numbers, packet rates are slowed down so they can be followed, and the OT code covers plain-text inserts and deletes only.',
}
