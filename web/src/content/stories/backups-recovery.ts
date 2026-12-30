import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const svc = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: -9, y: 0, label: 'invoice-svc', sub: 'Go service', go: 'http.Server', load: 0.4, ...extra,
})
const primary = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: -2, y: 0, label: 'invoices db', sub: 'PostgreSQL, 600 GB', load: 0.45, tags, ...extra,
})
const replica = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'replica', x: 8, y: -6, label: 'replica', sub: 'zone B, streaming', ...extra,
})
const bucket = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 6, y: 6, label: 'backup bucket', sub: 'same account', tags, ...extra,
})
const wal = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'log', x: -2, y: 9, label: 'WAL archiver', sub: 'ships every segment', state: 'new', ...extra,
})
const offsite = (tags: SceneTag[] = []): Record<string, SceneEntity> => ({
  vaultArea: { kind: 'region', x: 16, y: 8, w: 8, h: 7, label: 'backup account' },
  off: { kind: 'storage', x: 17, y: 8, label: 'offsite copy', sub: 'other region', tags },
})

type Opts = {
  dbTags?: SceneTag[]
  bucketTags?: SceneTag[]
  bucketSub?: string
  withWal?: boolean
  offTags?: SceneTag[] | false
  extra?: Record<string, SceneEntity>
  links?: Record<string, SceneLink>
  flows?: SceneFlow[]
}

const system = (o: Opts = {}): Scene => {
  const hasOff = o.offTags !== undefined && o.offTags !== false
  return {
    entities: {
      svc: svc(),
      db: primary(o.dbTags),
      replica: replica(),
      bucket: bucket(o.bucketTags, o.bucketSub ? { sub: o.bucketSub } : {}),
      ...(o.withWal ? { wal: wal() } : {}),
      ...(hasOff ? offsite(o.offTags || []) : {}),
      ...o.extra,
    },
    links: {
      sd: { from: 'svc', to: 'db' },
      dr: { from: 'db', to: 'replica', style: 'dashed', label: 'streaming' },
      ...(o.withWal
        ? { dw: { from: 'db', to: 'wal' }, wb: { from: 'wal', to: 'bucket' } }
        : { db: { from: 'db', to: 'bucket', style: 'dashed', label: 'nightly dump' } }),
      ...(hasOff ? { bo: { from: 'bucket', to: 'off', style: 'dashed', label: 'replicate' } } : {}),
      ...o.links,
    },
    flows: [
      { route: ['sd'], rate: 2.4, pattern: ['req', 'write', 'req'], back: true },
      { route: ['dr'], kind: 'write', rate: 1 },
      ...(o.withWal ? [{ route: ['dw', 'wb'], kind: 'write' as const, rate: 0.8 }] : [{ route: ['db'], kind: 'heavy' as const, rate: 0.2 }]),
      ...(hasOff ? [{ route: ['bo'], kind: 'heavy' as const, rate: 0.3 }] : []),
      ...(o.flows ?? []),
    ],
  }
}

const protectedTags: SceneTag[] = [{ text: 'object lock 35 d', tone: 'green', icon: 'lock' }, { text: 'encrypted', icon: 'key' }]

export const story: Story = {
  id: 'backups-recovery',
  part: 'engineering',
  title: 'Backups & Disaster Recovery',
  summary: 'RPO and RTO, point-in-time recovery, offsite copies, and the restore drill that proves the backups work.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'rpo', label: 'Worst-case data loss', unit: 'none', good: 'low' },
    { id: 'rto', label: 'Time to restore', unit: 'none', good: 'low' },
    { id: 'copies', label: 'Independent copies', unit: 'count', good: 'high' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'write / WAL segment' },
    { kind: 'heavy', label: 'backup or restore data' },
    { kind: 'poison', label: 'bad write' },
    'fail',
  ],
  goals: [
    { text: 'Why a replica is not a backup', step: 1 },
    { text: 'RPO and RTO as business targets', step: 2 },
    { text: 'Base backups, WAL archiving and point-in-time recovery', step: 4 },
    { text: '3-2-1 copies, immutability and ransomware', step: 6 },
    { text: 'The restore drill that measures real restore time', step: 8 },
    { text: 'Runbooks and recovering from losing a region', step: 10 },
  ],
  steps: [
    {
      short: 'Covered?',
      chapter: 'setup',
      title: '"We have backups"',
      body: [
        '`invoice-svc` stores every invoice our customers send in a 600 GB PostgreSQL database. A streaming replica in a second zone takes over if the primary\'s machine dies. Every night a job runs `pg_dump` into a bucket in the same cloud account.',
        'Ask the team about backups and they say "covered". Ask how much data a restore would lose, or how long it would take, and nobody knows. Nobody has ever restored the 600 GB dump.',
      ],
      callout: { kind: 'insight', text: 'Nobody wants backups. They want restores. A backup only has value at the moment you restore from it.' },
      metrics: { rpo: '24 h', rto: 'unknown', copies: 1 },
      scene: system({ bucketTags: [{ text: 'last dump 22 h ago', tone: 'amber', icon: 'clock' }] }),
    },
    {
      short: 'Replica',
      chapter: 'problem',
      title: 'The replica copied the mistake',
      body: [
        'At 14:02 a support script meant for one tenant runs without its `WHERE` clause and marks 2 million invoices as void. The primary commits it. Within a second the replica applies exactly the same change, because that is its job.',
        'Replication protects against losing a **machine**. It does nothing against a bad write, a buggy release, a deleted table or an attacker: those replicate too. Our only other copy is last night\'s dump, 22 hours old.',
      ],
      callout: { kind: 'warn', text: 'High availability and backups solve different problems. You need both: replicas for uptime, backups for going back in time.' },
      changes: ['+ Bad UPDATE at 14:02', '~ Replica applies it within a second', '~ Last good copy: 22 hours old'],
      metrics: { rpo: '24 h', rto: 'unknown', copies: 1 },
      predict: {
        question: 'A script wrongly voids 2 million invoices on the primary at 14:02. What does the streaming replica contain at 14:03?',
        hint: 'A replica copies every committed change, good or bad.',
      },
      scene: {
        entities: {
          ...system().entities,
          db: primary([{ text: '2M rows voided', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          replica: replica({ state: 'hot', tags: [{ text: 'same 2M rows voided', tone: 'red', icon: 'alert' }] }),
          bucket: bucket([{ text: 'last dump 22 h ago', tone: 'amber', icon: 'clock' }]),
          script: { kind: 'job', x: -9, y: -8, label: 'support script', sub: 'no WHERE clause', state: 'hot', tags: [{ text: '14:02', tone: 'red', icon: 'bug' }] },
        },
        links: {
          sd: { from: 'svc', to: 'db' },
          dr: { from: 'db', to: 'replica', style: 'dashed', label: 'streaming' },
          db: { from: 'db', to: 'bucket', style: 'dashed', label: 'nightly dump' },
          scd: { from: 'script', to: 'db' },
        },
        flows: [
          { route: ['sd'], rate: 1.8, back: true },
          { route: ['scd', 'dr'], kind: 'poison', rate: 1.2 },
        ],
      },
    },
    {
      short: 'RPO & RTO',
      chapter: 'technique',
      title: 'Two numbers the business must choose',
      body: [
        '**RPO** (recovery point objective) is how much recent data you can afford to lose, measured in time. **RTO** (recovery time objective) is how long you can afford to be down while you restore. A nightly dump means an RPO of up to 24 hours; our RTO is unknown.',
        'These are business decisions with a price. Finance agrees: invoices need RPO 5 minutes and RTO 1 hour; the analytics warehouse can live with RPO 24 hours and RTO 2 days, because it can be rebuilt. Each data set gets its own targets, and smaller numbers cost more.',
      ],
      callout: { kind: 'tip', text: 'Write RPO and RTO per data set in the service\'s docs, next to who agreed to them. Targets nobody signed up for are just wishes.' },
      changes: ['+ Invoices: RPO 5 min, RTO 1 h', '+ Analytics: RPO 24 h, RTO 2 days', '~ Today: RPO 24 h, RTO unknown'],
      metrics: { rpo: '24 h', rto: 'unknown', copies: 1 },
      scene: system({
        dbTags: [{ text: 'target RPO 5 min', tone: 'blue', icon: 'flag' }, { text: 'target RTO 1 h', tone: 'blue', icon: 'timer' }],
        bucketTags: [{ text: 'actual RPO 24 h', tone: 'red', icon: 'alert' }],
      }),
    },
    {
      short: 'Base + WAL',
      chapter: 'technique',
      title: 'Base backups plus a stream of changes',
      body: [
        'PostgreSQL writes every change to its write-ahead log (**WAL**) before applying it. Two pieces give us a much better RPO. A **base backup** is a full physical copy of the data files, taken nightly while the database runs (for example with `pg_basebackup` or a tool like pgBackRest, WAL-G or Barman). **WAL archiving** ships every finished WAL segment to the bucket, continuously.',
        'A logical dump is still useful for moving data between versions or copying one table, but a physical base backup plus WAL is what lets you restore a large database quickly and to any moment. Incremental backups, which copy only what changed since the last one, keep nightly backups small.',
      ],
      callout: { kind: 'warn', text: 'A backup job that silently stops running reports no errors. Alert on the *age* of the newest backup and WAL segment, not only on job failures.' },
      changes: ['+ Nightly base backup (physical)', '+ Continuous WAL archiving', '~ RPO 24 h → about 1 min', '+ Alert when backups get old'],
      metrics: { rpo: '~1 min', rto: 'unknown', copies: 1 },
      scene: system({
        withWal: true,
        bucketTags: [{ text: 'base: nightly', icon: 'layers' }, { text: 'WAL: 40 s ago', tone: 'green', icon: 'clock' }],
        bucketSub: 'base backups + WAL',
      }),
      go: {
        code: `type BackupStatus struct {
	LastBaseBackup time.Time
	LastWALArchive time.Time
}

// staleness returns problems to page on; empty means backups look fresh.
func staleness(s BackupStatus, now time.Time, rpo time.Duration) []string {
	var problems []string
	if age := now.Sub(s.LastWALArchive); age > rpo {
		problems = append(problems, fmt.Sprintf("newest WAL segment is %v old (RPO %v)", age.Round(time.Second), rpo))
	}
	if age := now.Sub(s.LastBaseBackup); age > 26*time.Hour {
		problems = append(problems, fmt.Sprintf("last base backup was %v ago", age.Round(time.Minute)))
	}
	return problems
}`,
        caption: 'Run a check like this every minute from a different system than the backup job itself, and page when it returns anything. Passing `now` in keeps it easy to test.',
        lesson: 'l3-time-basics',
      },
    },
    {
      short: 'PITR',
      chapter: 'technique',
      title: 'Restore to 14:01:59',
      body: [
        '**Point-in-time recovery** restores the last base backup before the incident to a new server, then replays archived WAL up to a target you choose: `14:01:59`, one second before the bad script. Every invoice written until then is back; the 2 million voids never happened.',
        'Restore to a **new** instance, not over the primary. Check the data there, then either switch the service over or copy the affected rows back into production, which keeps the good writes made after 14:02.',
      ],
      callout: { kind: 'insight', text: 'For a full loss, RPO is now the archiving delay (seconds to a minute). For a bad write, you choose the point: just before the mistake.' },
      changes: ['+ New instance restored from base backup', '+ WAL replayed to 14:01:59', '~ 2M voided invoices recovered'],
      metrics: { rpo: '~1 min', rto: 'untested', copies: 1 },
      predict: {
        question: 'With a nightly base backup and continuous WAL archiving, how much data do you lose if you restore to 14:01:59 after a bad write at 14:02?',
        hint: 'The archive holds every change, in order, up to about a minute ago.',
      },
      scene: system({
        withWal: true,
        bucketSub: 'base backups + WAL',
        bucketTags: [{ text: 'WAL: 40 s ago', tone: 'green', icon: 'clock' }],
        extra: { restore: { kind: 'db', x: 15, y: -3, label: 'restored copy', sub: 'target 14:01:59', state: 'new', tags: [{ text: 'replaying WAL', tone: 'blue', icon: 'replay' }] } },
        links: { br: { from: 'bucket', to: 'restore', label: 'restore' } },
        flows: [{ route: ['br'], kind: 'heavy', rate: 0.8 }],
      }),
    },
    {
      short: '3-2-1',
      chapter: 'technique',
      title: 'Three copies, two kinds, one far away',
      body: [
        'All our backups sit in one bucket, in one region, in the same cloud account as production. One bad credential, one deleted account or one regional disaster takes the database and its backups together.',
        'The **3-2-1** rule: at least **3** copies of the data, on **2** different kinds of storage, with **1** offsite. Here: the live database, the backup bucket, and a replicated copy in another region inside a **separate backup account** that production credentials cannot touch.',
      ],
      callout: { kind: 'tip', text: 'Separate the failure domains, not just the data: different region, different account, different people with access.' },
      changes: ['+ Separate backup account', '+ Copy replicated to another region', '~ Independent copies 1 → 3'],
      metrics: { rpo: '~1 min', rto: 'untested', copies: 3 },
      scene: system({ withWal: true, bucketSub: 'base backups + WAL', offTags: [{ text: 'other region', icon: 'globe' }] }),
    },
    {
      short: 'Ransomware',
      chapter: 'problem',
      title: 'Attackers delete the backups first',
      body: [
        'Ransomware crews know backups ruin their business, so after stealing admin credentials they delete or encrypt the backups first, and only then the database. If production credentials can delete backups, so can anyone who steals them.',
        'Defences: make backups **immutable** for a retention period (for example object lock or WORM storage, where even an admin cannot delete a version before it expires); let production write backups but never delete them; require separate, rarely used credentials with MFA for the backup account; and alert on any attempt to delete or shorten retention.',
      ],
      callout: { kind: 'warn', text: 'Keep retention longer than the time an intruder might stay hidden. If the earliest clean backup has already expired, immutability does not help.' },
      changes: ['+ Stolen admin credentials', '+ Object lock: 35-day retention', '~ Delete attempts fail and alert', '~ Production can write, not delete'],
      metrics: { rpo: '~1 min', rto: 'untested', copies: 3 },
      scene: system({
        withWal: true,
        bucketSub: 'write-only from prod',
        bucketTags: protectedTags,
        offTags: [{ text: 'object lock 35 d', tone: 'green', icon: 'lock' }],
        dbTags: [{ text: 'encrypted by attacker', tone: 'red', icon: 'alert' }],
        extra: { attacker: { kind: 'user', x: -11, y: 10, label: 'intruder', sub: 'stolen admin creds', state: 'hot', tags: [{ text: 'delete backups', tone: 'red', icon: 'bug' }] } },
        links: { xb: { from: 'attacker', to: 'bucket', via: [[-11, 13], [6, 13]], fail: 1 }, xd: { from: 'attacker', to: 'db', fail: 1 } },
        flows: [{ route: ['xb'], kind: 'fail', rate: 1 }, { route: ['xd'], kind: 'fail', rate: 0.6 }],
      }),
    },
    {
      short: 'Encrypt',
      chapter: 'technique',
      title: 'Encrypt the backups, protect the keys',
      body: [
        'A backup holds every customer\'s data, so a leaked backup is a full breach. Encrypt backups at rest and in transit, with keys from a KMS or secrets manager. Then the key matters as much as the data: if the key is lost or deleted, every backup it protects is unreadable.',
        'So keep key access separate from backup access, back up or replicate the key material into the recovery account following your KMS\'s documented procedure, and record a checksum with each backup so a restore can prove the bytes are the ones written.',
      ],
      callout: { kind: 'tip', text: 'Many KMSs schedule key deletion after a waiting period instead of deleting at once. Alert on any scheduled deletion of a backup key.' },
      changes: ['+ Backups encrypted with KMS keys', '+ Keys recoverable from the backup account', '+ SHA-256 manifest per backup'],
      metrics: { rpo: '~1 min', rto: 'untested', copies: 3 },
      scene: system({
        withWal: true,
        bucketSub: 'write-only from prod',
        bucketTags: protectedTags,
        offTags: [{ text: 'object lock 35 d', tone: 'green', icon: 'lock' }],
        extra: { kms: { kind: 'vault', x: -10, y: 10, label: 'KMS', sub: 'backup keys', state: 'new', tags: [{ text: 'key copy offsite', icon: 'key' }] } },
        links: { kw: { from: 'kms', to: 'wal', style: 'dashed' } },
        flows: [{ route: ['kw'], kind: 'req', rate: 0.4, back: true }],
      }),
      go: {
        code: `// Uploader is the one thing the backup job needs from object storage.
type Uploader interface {
	Put(ctx context.Context, key string, r io.Reader) (int64, error)
}

func upload(ctx context.Context, u Uploader, key string, src io.Reader) (Manifest, error) {
	h := sha256.New()
	n, err := u.Put(ctx, key, io.TeeReader(src, h)) // hash while streaming
	if err != nil {
		return Manifest{}, fmt.Errorf("upload %s: %w", key, err)
	}
	return Manifest{
		Key:    key,
		Bytes:  n,
		SHA256: hex.EncodeToString(h.Sum(nil)),
		Taken:  time.Now().UTC(),
	}, nil
}`,
        caption: '`io.TeeReader` feeds every byte to the hash as it streams to storage, so a 600 GB backup is never held in memory. The restore side hashes again and compares with the manifest.',
        lesson: 'l3-io-readers-writers',
      },
    },
    {
      short: 'Drill',
      chapter: 'case',
      title: 'The restore drill',
      body: [
        'Once a month an automated job restores the latest backup to a fresh, isolated instance, replays WAL, runs checks (row counts, the newest invoice timestamp, a few real application queries), records how long it all took, and tears the instance down.',
        'The first drill took **3 hours 40 minutes**, far over the 1-hour RTO: downloading 600 GB from a cold storage class was slow, and a full day of WAL took ages to replay. Base backups every 6 hours, incrementals and a faster storage class for recent backups brought it to 50 minutes. Without the drill, we would have learned this during an outage.',
      ],
      callout: { kind: 'insight', text: 'A backup you have never restored is a hope, not a backup. The drill is the only test that measures your real RTO.' },
      changes: ['+ Monthly automated restore drill', '~ First drill: 3 h 40 min', '~ Base backups nightly → every 6 h', '~ Restore time → 50 min'],
      metrics: { rpo: '~1 min', rto: '50 min', copies: 3 },
      predict: {
        question: 'The backup job has reported success every night for a year. What do you actually know about your ability to restore?',
        hint: 'What exactly did "success" check?',
      },
      scene: system({
        withWal: true,
        bucketSub: 'write-only from prod',
        bucketTags: protectedTags,
        offTags: [{ text: 'object lock 35 d', tone: 'green', icon: 'lock' }],
        extra: {
          drill: { kind: 'job', x: 15, y: -10, label: 'restore drill', sub: 'monthly, automated', go: 'time.Since', state: 'new', tags: [{ text: 'took 50 min', tone: 'green', icon: 'timer' }] },
          restore: { kind: 'db', x: 15, y: -3, label: 'drill instance', sub: 'isolated, then deleted', tags: [{ text: 'checks pass', tone: 'green', icon: 'check' }] },
        },
        links: { br: { from: 'bucket', to: 'restore', label: 'restore' }, dri: { from: 'drill', to: 'restore' } },
        flows: [{ route: ['br'], kind: 'heavy', rate: 0.8 }, { route: ['dri'], rate: 0.6, back: true }],
      }),
      go: {
        code: `func drill(ctx context.Context, r Restorer, rto time.Duration) error {
	start := time.Now()
	db, err := r.RestoreLatest(ctx) // a fresh, isolated instance
	if err != nil {
		return fmt.Errorf("restore: %w", err)
	}
	defer r.Destroy(context.WithoutCancel(ctx), db)

	var newest time.Time
	err = db.QueryRowContext(ctx, "SELECT max(created_at) FROM invoices").Scan(&newest)
	if err != nil {
		return fmt.Errorf("verify: %w", err)
	}
	took := time.Since(start)
	slog.Info("restore drill", "took", took, "data_age", time.Since(newest))
	if took > rto {
		return fmt.Errorf("restore took %v, over the %v RTO", took, rto)
	}
	return nil
}`,
        caption: 'The drill fails loudly when the restore breaks, the data is missing or the time exceeds the RTO. `context.WithoutCancel` lets cleanup run even if the drill\'s context was cancelled.',
        lesson: 'l4-context-cancel',
      },
    },
    {
      short: 'Beyond the DB',
      chapter: 'technique',
      title: 'Everything else you would need',
      body: [
        'A restored database is not a working service. **Object storage** holds every invoice PDF: turn on versioning (so overwrites and deletes keep old versions) and replicate to the backup account. Replication alone copies deletes; versioning plus retention is what lets you go back.',
        '**Secrets**: if the secrets manager is lost, nothing can decrypt or connect, so back it up by its own documented procedure. **Configuration and infrastructure** live as code in git, so the platform can be rebuilt. And decide on purpose what you will *not* back up: caches, search indexes and queues you can rebuild from the source of truth.',
      ],
      callout: { kind: 'tip', text: 'List every stateful thing the service needs, with its owner, its backup method and its RPO. Gaps are easy to see in a table and impossible to see in your head.' },
      changes: ['+ PDF bucket: versioning + replication', '+ Secrets manager backed up', '+ Infrastructure as code in git', '~ Caches and indexes: rebuilt, not backed up'],
      metrics: { rpo: '~1 min', rto: '50 min', copies: 3 },
      scene: system({
        withWal: true,
        bucketSub: 'write-only from prod',
        bucketTags: protectedTags,
        offTags: [{ text: 'DB + PDFs + secrets', tone: 'green', icon: 'check' }],
        extra: {
          pdfs: { kind: 'storage', x: -9, y: -8, label: 'invoice PDFs', sub: 'versioned', state: 'new', tags: [{ text: 'versioning on', tone: 'green', icon: 'layers' }] },
          secrets: { kind: 'vault', x: -10, y: 10, label: 'secrets manager', sub: 'backed up', state: 'new', tags: [{ text: 'snapshot daily', icon: 'key' }] },
        },
        links: { sp: { from: 'svc', to: 'pdfs' }, ss: { from: 'svc', to: 'secrets', style: 'dashed' } },
        flows: [{ route: ['sp'], kind: 'write', rate: 0.6 }, { route: ['ss'], kind: 'req', rate: 0.3, back: true }],
      }),
    },
    {
      short: 'Runbook',
      chapter: 'case',
      title: 'A runbook for the worst day',
      body: [
        'At 3 a.m., under pressure, nobody should improvise a restore. The **runbook** says who can declare a disaster, where the break-glass credentials for the backup account live, the exact commands to restore and to choose a recovery target, how to verify the data, how to point `invoice-svc` at the new database, and who tells customers. The drill runs from this runbook, so it stays correct.',
        'For losing a whole region, choose a level by RTO and budget: **backup and restore** in another region (hours, cheapest), a **pilot light** with data replicated and minimal servers ready, a **warm standby** running at small scale, or **active-active** in both regions (seconds, most expensive and complex).',
      ],
      callout: { kind: 'tip', text: 'Store the runbook where you can read it when production is down: not only on the wiki that runs on the infrastructure you are trying to restore.' },
      changes: ['+ Runbook used by every drill', '+ Break-glass access to the backup account', '+ Region-loss plan: pilot light'],
      metrics: { rpo: '~1 min', rto: '50 min', copies: 3 },
      scene: system({
        withWal: true,
        bucketSub: 'write-only from prod',
        bucketTags: protectedTags,
        offTags: [{ text: 'restore target', tone: 'blue', icon: 'globe' }],
        extra: {
          oncall: { kind: 'user', x: -9, y: 9, label: 'on-call engineer', sub: 'follows the runbook', tags: [{ text: 'break-glass', icon: 'key' }] },
          standby: { kind: 'db', x: 14, y: -4, label: 'pilot light', sub: 'other region', state: 'off', tags: [{ text: 'ready to scale', tone: 'gray', icon: 'zap' }] },
        },
        links: { os: { from: 'off', to: 'standby', style: 'dashed' }, ow: { from: 'oncall', to: 'wal', style: 'dashed' } },
        flows: [{ route: ['os'], kind: 'heavy', rate: 0.3 }],
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Replicas keep you up; backups take you back in time. Agree RPO and RTO per data set, take physical base backups and archive WAL continuously for point-in-time recovery, and alert on backup age. Keep 3 copies on 2 kinds of storage with 1 offsite in a separate account, make them immutable and encrypted, and protect the keys as carefully as the data.',
        'Back up object storage and secrets too, and prove all of it with automated restore drills driven by a runbook. When the worst day does come, the people side matters as much as the bytes: see **Incidents & On-call**.',
      ],
      metrics: { rpo: '~1 min', rto: '50 min', copies: 3 },
      scene: system({ withWal: true, bucketSub: 'write-only from prod', bucketTags: protectedTags, offTags: [{ text: 'object lock 35 d', tone: 'green', icon: 'lock' }] }),
    },
  ],
  lessons: ['b7-ops-disaster-recovery', 'b3-tx-wal-durability', 'b3-scale-read-replicas', 'b6-cloud-storage', 'l7-secrets', 'b7-chaos-game-days'],
  goTakeaway:
    'Backup tooling in Go is mostly careful plumbing: stream with `io.Reader` and `io.TeeReader` so huge backups never sit in memory, hash with `crypto/sha256` and store a manifest next to each backup, keep storage behind a small interface so the job is testable, and pass `context.Context` everywhere so long uploads and restores can be cancelled. The parts that matter most are checks, not copies: a freshness check that pages when the newest backup is too old, and an automated restore drill that measures elapsed time with `time.Since` and fails when it exceeds the RTO.',
  modelNote: 'A conceptual model: sizes, times and retention periods are illustrative. Backup tools and storage features are named as examples; check their documentation for exact behaviour and commands. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'A backup is worth exactly what a restore gives back. Think in failure scenarios (a machine dies, someone deletes data, an attacker gets admin, a region goes dark) and, for each one, ask which copy survives it, how old that copy is (RPO) and how long it takes to bring back (RTO). Prove the answers with drills.',
    questions: [
      'How much data can we lose (RPO), and how long can we be down (RTO), for each data set?',
      'Which failures does each copy survive: machine loss, bad write, account compromise, region loss?',
      'Could the credentials that run production delete or encrypt the backups?',
      'If the encryption key or the secrets manager disappeared, could we still restore?',
      'When did we last restore for real, and how long did it take?',
    ],
    approach: [
      'List every stateful thing the service needs (databases, object storage, secrets, config) and agree RPO and RTO for each.',
      'Pick a method per item that meets its RPO: base backups plus WAL archiving, versioned and replicated buckets, secret-store snapshots.',
      'Separate failure domains: another region, another account, immutable retention, write-only access from production.',
      'Monitor backup freshness from outside the backup system and page on stale backups.',
      'Automate restore drills from the runbook, measure the time against the RTO, and fix whatever is slow.',
    ],
    rulesOfThumb: [
      'A replica is not a backup: anything written to the primary, including mistakes, reaches the replica within seconds.',
      'Restore to a new instance first, verify, then switch or copy back; never restore over the only copy of production.',
      'Retention should be longer than an intruder could plausibly stay unnoticed; weeks, not days, for critical data.',
      'If a restore has not been tested in the last few months, treat its RTO as unknown.',
    ],
    misconceptions: [
      { myth: 'We have a replica in another zone, so we are covered.', reality: 'Replicas protect against losing hardware. Bad writes, bugs, deletes and ransomware replicate to them immediately.' },
      { myth: 'The backup job succeeds every night, so backups work.', reality: 'A successful job proves bytes were written somewhere. Only a restore proves they are complete, readable, decryptable and fast enough to bring back.' },
      { myth: 'Cloud storage is durable, so a copy in the same account is safe.', reality: 'Durability protects against disks failing, not against someone with your credentials deleting the bucket. Separate accounts and immutability do.' },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'think-like-an-attacker'],
  },
}
