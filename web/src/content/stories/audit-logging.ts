import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const t = (text: string, tone?: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const admin = (x: E = {}): SceneEntity => ({ kind: 'user', x: -11, y: 0, label: 'tenant admin', sub: 'Larkspur Ltd', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: -5, y: 0, label: 'Payroll API', sub: 'Go service', go: 'http.Server', ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 1, y: 0, label: 'payroll db', sub: 'payees, salaries', ...x })
const applogs = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: -5, y: 6, label: 'app logs', sub: 'kept 14 days', ...x })
const outbox = (x: E = {}): SceneEntity => ({ kind: 'log', x: 1, y: 6, label: 'audit_outbox', sub: 'same db, same tx', ...x })
const relay = (x: E = {}): SceneEntity => ({ kind: 'worker', x: 7, y: 6, label: 'audit relay', sub: 'ships in order', go: 'for { … }', ...x })
const store = (x: E = {}): SceneEntity => ({ kind: 'log', x: 13, y: 6, label: 'audit log', sub: 'security account', ...x })
const worm = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 13, y: 0, label: 'WORM archive', sub: 'object lock', ...x })
const siem = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: 13, y: -6, label: 'SIEM', sub: 'detections, alerts', ...x })
const tenantView = (x: E = {}): SceneEntity => ({ kind: 'browser', x: 19, y: 6, label: 'tenant audit page', sub: 'own events only', ...x })
const insider = (x: E = {}): SceneEntity => ({ kind: 'user', x: 1, y: -6, label: 'stolen DB login', sub: 'full write access', ...x })
const agent = (x: E = {}): SceneEntity => ({ kind: 'user', x: -11, y: -6, label: 'support agent', sub: 'view-as-customer', ...x })

const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const core = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: link('admin', 'api', extra.ua),
  ad: link('api', 'db', extra.ad),
})
const pipeline = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ...core(extra),
  ao: link('api', 'outbox', { via: [[-2, 0], [-2, 6]], ...extra.ao }),
  or: link('outbox', 'relay', extra.or),
  rs: link('relay', 'store', extra.rs),
})
const writes = (rate = 0.8) => [
  { route: ['ua', 'ad'], rate: 1.2, back: true },
  { route: ['ao', 'or', 'rs'], kind: 'write' as const, rate },
]

export const story: Story = {
  id: 'audit-logging',
  part: 'security',
  title: 'Audit Logging',
  summary: 'Who did what, when: audit events versus app logs, tamper evidence, retention and protecting the log itself.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'actor', label: 'Changes with a known actor', unit: 'pct', good: 'high' },
    { id: 'kept', label: 'History kept for', unit: 'none' },
    { id: 'tamper', label: 'Edits to history detectable', unit: 'none' },
    { id: 'lag', label: 'Audit relay lag', unit: 'none' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'audit event' },
    { kind: 'msg', label: 'app log line' },
    { kind: 'poison', label: 'tampering' },
    { kind: 'mine', label: 'sensitive read' },
    { kind: 'heavy', label: 'hourly batch' },
    { kind: 'ping', label: 'verification' },
    { kind: 'fail', label: 'refused' },
    { kind: 'retry', label: 'retry' },
  ],
  goals: [
    { text: 'Why app logs cannot answer "who changed this?"', step: 0 },
    { text: 'The fields of an audit event: actor, action, target, time, outcome', step: 1 },
    { text: 'Writing the audit record in the same transaction as the change', step: 2 },
    { text: 'Append-only storage and hash chains that reveal tampering', step: 4 },
    { text: 'Retention, WORM storage and who may read the audit log', step: 6 },
    { text: 'Running the audit pipeline: lag, gaps and verification', step: 8 },
  ],
  steps: [
    {
      short: 'Who did it?',
      chapter: 'problem',
      title: 'Who changed the bank account?',
      body: [
        'A customer of our payroll product calls: this month\'s salary for one employee went to an unknown bank account. Someone changed the payee\'s bank details 20 days ago. They ask a simple question: who did it, from where, and when?',
        'Our app logs hold lines like `PUT /v1/payees/88 200 41ms`. No user, no tenant, no old or new value. And they are kept for 14 days, so the line from 20 days ago is gone anyway. App logs were built to debug the service, not to answer for it.',
      ],
      callout: { kind: 'warn', text: 'If you cannot say who changed money, permissions or personal data, you cannot investigate fraud, pass an enterprise security review, or prove your own staff did nothing wrong.' },
      predict: {
        question: 'The change happened 20 days ago and app logs are kept for 14. What can those logs tell us, even if they had survived?',
        hint: 'Look at what a typical access log line contains.',
      },
      metrics: { actor: 0, kept: '14 days', tamper: 'no', lag: 'none' },
      scene: {
        entities: {
          admin: admin({ tags: [t('or was it?', 'amber', 'alert')] }),
          api: api(),
          db: db({ tags: [t('iban changed', 'red', 'alert')] }),
          applogs: applogs({ tags: [t('no actor', 'red', 'ban'), t('rotated after 14 d', 'amber', 'clock')] }),
        },
        links: { ...core(), al: link('api', 'applogs') },
        flows: [{ route: ['ua', 'ad'], rate: 1.2, back: true }, { route: ['al'], kind: 'msg', rate: 1 }],
      },
    },
    {
      short: 'Audit event',
      chapter: 'technique',
      title: 'An audit event is a different thing from a log line',
      body: [
        'An **audit event** is a business record of one action: the **actor** (which user, service or support agent, and on whose behalf), the **action** (`payee.bank_account.update`), the **target** (payee 88 in tenant Larkspur), the **time** from the server clock, and the **outcome** (success, denied, error). Add context: request id, source IP, user agent, and which fields changed.',
        'The two streams differ in every way that matters. App logs are for engineers: free-form, sampled when noisy, kept days or weeks, and losing a few is fine. Audit events are for customers, security and auditors: a fixed schema, never sampled, kept for months or years, and a missing one is a defect.',
        'Record **denied** attempts too. Five failed attempts to change bank details before the one that worked is exactly what an investigator needs.',
      ],
      callout: { kind: 'tip', text: 'Record which fields changed, but think before storing values. "iban changed" is usually enough; a full before-and-after copy turns the audit log into a second database of personal and financial data.' },
      changes: ['+ Audit event schema', '+ Denied attempts recorded', '~ App logs stay for debugging'],
      metrics: { actor: 100, kept: '14 days', tamper: 'no', lag: 'none' },
      scene: {
        entities: {
          admin: admin(),
          api: api({ tags: [t('emits audit events', 'green', 'list')] }),
          db: db(),
          applogs: applogs({ tags: [t('for debugging', 'gray', 'bug')] }),
          outbox: outbox({ label: 'audit_events', sub: 'table in payroll db', state: 'new', tags: [t('actor·action·target', 'blue', 'id')] }),
        },
        links: { ...core(), al: link('api', 'applogs'), ao: link('api', 'outbox', { via: [[-2, 0], [-2, 6]] }) },
        flows: [{ route: ['ua', 'ad'], rate: 1.2, back: true }, { route: ['al'], kind: 'msg', rate: 1 }, { route: ['ao'], kind: 'write', rate: 0.8 }],
      },
      go: {
        code: `// AuditEvent answers: who did what, to which thing, when, and did it work?
type AuditEvent struct {
	ID         string    \`json:"id"\`
	Time       time.Time \`json:"time"\` // server clock, UTC
	TenantID   string    \`json:"tenant_id"\`
	Actor      Actor     \`json:"actor"\`
	Action     string    \`json:"action"\` // "payee.bank_account.update"
	TargetType string    \`json:"target_type"\`
	TargetID   string    \`json:"target_id"\`
	Outcome    string    \`json:"outcome"\` // "success", "denied", "error"
	RequestID  string    \`json:"request_id"\`
	SourceIP   string    \`json:"source_ip"\`
	Fields     []string  \`json:"fields,omitempty"\` // names of changed fields, not values
}

type Actor struct {
	Type       string \`json:"type"\` // "user", "service", "support"
	ID         string \`json:"id"\`
	OnBehalfOf string \`json:"on_behalf_of,omitempty"\`
}`,
        caption: 'A typed struct, not a free-form log call, so every event has the same fields and a reviewer can see what is captured. `OnBehalfOf` records impersonation honestly: the agent acted, the customer did not.',
        lesson: 'l3-slog-basics',
      },
    },
    {
      short: 'Same tx',
      chapter: 'technique',
      title: 'Write the record with the change, or not at all',
      body: [
        'Where the event is written matters. If the handler commits the change and then calls an audit service, a crash or timeout in between leaves a change with no record. If it writes the record first, a failed change leaves a record of something that never happened.',
        'Use the **transactional outbox**: insert the audit event into an outbox table in the *same database transaction* as the change. Both commit or neither does. A separate relay reads the outbox in order and ships events onward, retrying until each is acknowledged. Delivery is at least once, so every event carries a unique id and the receiver ignores duplicates.',
      ],
      changes: ['+ audit_outbox in the same transaction', '+ Relay ships events in order', '~ Events have unique ids for dedup'],
      metrics: { actor: 100, kept: '14 days', tamper: 'no', lag: '0.8 s' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db({ tags: [t('one transaction', 'green', 'check')] }),
          outbox: outbox({ tags: [t('commits with change', 'green', 'check')] }),
          relay: relay({ state: 'new', tags: [t('at least once', 'blue', 'replay')] }),
          store: store({ sub: 'same account (for now)', state: 'new' }),
        },
        links: pipeline(),
        flows: writes(),
      },
      go: {
        code: `func (s *Store) UpdatePayeeAccount(ctx context.Context, ev AuditEvent, payeeID, iban string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, \`UPDATE payees SET iban = $1 WHERE id = $2\`, iban, payeeID)
	if err != nil {
		return err
	}
	payload, err := json.Marshal(ev)
	if err != nil {
		return err
	}
	// Same transaction: the change and its audit record commit together or not at all.
	_, err = tx.ExecContext(ctx, \`INSERT INTO audit_outbox (payload) VALUES ($1)\`, payload)
	if err != nil {
		return err
	}
	return tx.Commit()
}`,
        caption: '`database/sql` transactions make the change and its audit record atomic. `defer tx.Rollback()` is safe after a successful `Commit`; it simply returns an error that we ignore.',
        lesson: 'l5-outbox',
      },
    },
    {
      short: 'Tampering',
      chapter: 'problem',
      title: 'The attacker can edit history too',
      body: [
        'The investigation finds the attacker used a database password leaked from an old CI job. With it they changed the bank account, then ran `DELETE FROM audit_events WHERE target_id = \'88\'` and an `UPDATE` on the app\'s own audit rows. The record now says nothing happened.',
        'An audit log that anyone with write access to the system can edit proves nothing. It must survive exactly the people and credentials it is meant to watch: attackers, insiders, and our own administrators.',
      ],
      predict: {
        question: 'The audit rows live in the same database the attacker could write to. What can we now prove about payee 88?',
        hint: 'Can you tell an edited table from an untouched one?',
      },
      changes: ['+ Leaked DB credential used', '~ Audit rows deleted and edited', '~ No way to tell'],
      metrics: { actor: 100, kept: '14 days', tamper: 'no', lag: '0.8 s' },
      scene: {
        entities: {
          admin: admin({ state: 'off' }),
          api: api(),
          db: db({ state: 'hot', tags: [t('iban changed', 'red', 'alert')] }),
          insider: insider({ state: 'new', tags: [t('attacker', 'red', 'user')] }),
          outbox: outbox({ state: 'hot', tags: [t('rows deleted', 'red', 'ban')] }),
          relay: relay(),
          store: store({ sub: 'same account (for now)', state: 'hot', tags: [t('editable', 'red', 'unlock')] }),
        },
        links: {
          ...pipeline(),
          id: link('insider', 'db'),
          is: link('insider', 'store', { via: [[13, -6]] }),
        },
        flows: [{ route: ['id'], kind: 'poison', rate: 1 }, { route: ['is'], kind: 'poison', rate: 0.8 }, { route: ['ao', 'or', 'rs'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'Append-only',
      chapter: 'technique',
      title: 'Append-only, somewhere else, and chained',
      body: [
        'Three changes make history hard to rewrite. First, **separation**: the audit log lives in a different account owned by the security team, and the relay\'s credential can only append. No application role, and no production database admin, can update or delete there.',
        'Second, a **hash chain**: each entry stores a hash of its own content plus the previous entry\'s hash. Changing or removing any entry breaks every hash after it. Third, **anchoring**: a job regularly signs the latest hash and publishes it somewhere else (another account, a WORM bucket). A chain alone cannot reveal a truncated tail; a published anchor can. Certificate Transparency logs use the same idea at scale with Merkle trees.',
      ],
      callout: { kind: 'insight', text: 'Tamper-evident is not tamper-proof. A hash chain does not stop someone deleting entries; it makes the deletion detectable, which is what an investigation needs.' },
      changes: ['+ Audit log in a separate account', '+ Relay may append only', '+ Hash chain and signed anchors', '− DB admins cannot touch it'],
      metrics: { actor: 100, kept: '14 days', tamper: 'yes', lag: '0.9 s' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db(),
          insider: insider({ state: 'off', tags: [t('no access', 'gray', 'ban')] }),
          outbox: outbox(),
          relay: relay({ tags: [t('append-only role', 'green', 'lock')] }),
          store: store({ tags: [t('hash chained', 'green', 'hash'), t('anchor signed hourly', 'blue', 'key')] }),
        },
        links: {
          ...pipeline({ rs: { label: 'append' } }),
          is: link('insider', 'store', { via: [[13, -6]], style: 'cut', fail: 1 }),
        },
        flows: [...writes(), { route: ['is'], kind: 'fail', rate: 0.6 }],
      },
      go: {
        code: `// link hashes an entry together with the hash before it. Editing or removing
// any entry changes every hash after it, so a verifier notices.
func link(prev [32]byte, payload []byte) [32]byte {
	return sha256.Sum256(append(prev[:], payload...))
}

func verify(entries []Entry, anchor [32]byte) error {
	var prev [32]byte
	for i, e := range entries {
		if link(prev, e.Payload) != e.Hash {
			return fmt.Errorf("entry %d: hash mismatch", i)
		}
		prev = e.Hash
	}
	if prev != anchor {
		return errors.New("head differs from the published anchor")
	}
	return nil
}`,
        caption: '`crypto/sha256` arrays compare with `!=` directly. The verifier needs only the entries and the anchor published elsewhere; run it on a schedule and page on any mismatch.',
        lesson: 'l7-security-crypto',
      },
    },
    {
      short: 'WORM',
      chapter: 'technique',
      title: 'Write once, keep for years, then delete on time',
      body: [
        'Every hour the relay also writes a batch file to **WORM** (write once, read many) object storage, for example a bucket with S3 Object Lock in compliance mode. Until each object\'s retention date passes, nobody can delete or overwrite it, not even the account\'s root user.',
        'Set retention from your obligations, not by guessing. A common shape is a few months searchable in the audit store for investigations, and years in the archive; the exact period depends on your industry, your contracts and the laws you are under. Expiry is automatic too: keeping audit data longer than needed is a privacy risk of its own.',
      ],
      callout: { kind: 'warn', text: 'Compliance-mode locks cannot be shortened. Test with a short retention first; a mistake here means paying to store data you cannot delete until the date passes.' },
      changes: ['+ Hourly batches to WORM storage', '+ Retention set from obligations', '~ History kept 14 days → 7 years'],
      metrics: { actor: 100, kept: '7 years', tamper: 'yes', lag: '0.9 s' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db(),
          outbox: outbox(),
          relay: relay(),
          store: store({ sub: 'searchable 1 year', tags: [t('hash chained', 'green', 'hash')] }),
          worm: worm({ state: 'new', tags: [t('locked 7 years', 'green', 'lock'), t('then auto-expire', 'gray', 'timer')] }),
        },
        links: { ...pipeline(), sw: link('store', 'worm') },
        flows: [...writes(), { route: ['sw'], kind: 'heavy', rate: 0.4 }],
      },
    },
    {
      short: 'Readers',
      chapter: 'technique',
      title: 'Who may read the audit log?',
      body: [
        'The audit log is sensitive itself. It shows who looked at which salaries, from which IP addresses, at what times. So reading it needs its own permission, granted to few people, and **every read of the audit log is itself audited**.',
        'Customers get their own slice: an audit page and an export or stream into their own SIEM, filtered strictly by tenant. Enterprise buyers ask for this in security reviews. Internally, practise **separation of duties**: the engineers who run the payroll system cannot alter its audit trail, and the security team who reads it cannot change payroll.',
      ],
      changes: ['+ Tenant audit page and export', '+ Reads of the log are audited', '+ Stream to the SIEM'],
      metrics: { actor: 100, kept: '7 years', tamper: 'yes', lag: '0.9 s' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db(),
          outbox: outbox(),
          relay: relay(),
          store: store({ sub: 'searchable 1 year', tags: [t('reads audited too', 'blue', 'eye')] }),
          worm: worm(),
          siem: siem({ state: 'new' }),
          tenantView: tenantView({ state: 'new', tags: [t('tenant filter', 'green', 'filter')] }),
        },
        links: {
          ...pipeline(),
          sw: link('store', 'worm'),
          ss: link('store', 'siem', { via: [[16, 6], [16, -6]] }),
          st: link('store', 'tenantView'),
        },
        flows: [...writes(0.6), { route: ['ss'], kind: 'write', rate: 0.5 }, { route: ['st'], rate: 0.6, back: true }],
      },
    },
    {
      short: 'Support agent',
      chapter: 'case',
      title: 'Case: the support agent who looked around',
      body: [
        'Support staff can open a customer\'s account in *view-as-customer* mode to debug problems. Each session now records `actor = agent 17`, `on_behalf_of = admin of Larkspur`, a required ticket number, and an event for every sensitive page viewed, not only for changes.',
        'One night the SIEM rule "an agent viewed more than 50 tenants\' salary pages in an hour" fires. Agent 17 has opened 340, with no tickets. Because reads were audited, the team can say exactly whose data was seen and notify only those customers, instead of every customer. Quarterly access reviews then remove support access from people who no longer need it.',
      ],
      callout: { kind: 'tip', text: 'Audit reads of the most sensitive data, not just writes. A breach report needs to say what was *seen*, and "we do not know" means telling everyone.' },
      predict: {
        question: 'If only changes were audited, what could we tell customers about the 340 accounts the agent viewed?',
        hint: 'Viewing changes nothing.',
      },
      changes: ['+ View-as sessions need a ticket', '+ Sensitive reads audited', '+ SIEM rule on unusual volume'],
      metrics: { actor: 100, kept: '7 years', tamper: 'yes', lag: '0.9 s' },
      scene: {
        entities: {
          agent: agent({ state: 'hot', tags: [t('340 tenants, 1 h', 'red', 'eye')] }),
          admin: admin({ state: 'off' }),
          api: api({ tags: [t('on_behalf_of set', 'blue', 'users')] }),
          db: db(),
          outbox: outbox(),
          relay: relay(),
          store: store({ sub: 'searchable 1 year' }),
          siem: siem({ state: 'hot', tags: [t('rule fired', 'red', 'alert')] }),
        },
        links: {
          ...pipeline(),
          ga: link('agent', 'api'),
          ss: link('store', 'siem', { via: [[16, 6], [16, -6]] }),
        },
        flows: [
          { route: ['ga', 'ad'], kind: 'mine', rate: 2 },
          { route: ['ao', 'or', 'rs', 'ss'], kind: 'write', rate: 1.6 },
        ],
      },
    },
    {
      short: 'Failure',
      chapter: 'tradeoff',
      title: 'When the audit pipeline breaks',
      body: [
        'The audit store has an outage for 40 minutes. Should payroll changes stop? Thanks to the outbox they do not need to: events wait safely in the payroll database and the relay catches up afterwards. Without an outbox you would have to choose between **failing closed** (refuse the action, safe but an outage) and **failing open** (allow it unrecorded, available but a gap).',
        'Monitor the pipeline like a product: **relay lag** and outbox depth, **sequence gaps** per tenant, the hash-chain verifier\'s last success, and a daily count of audit events per action compared with the app\'s own metrics for the same actions. A silent drop in `payee.bank_account.update` events while bank changes continue is a bug or an attack. And restore a sample of the WORM archive now and then; an archive never read is an archive never tested.',
      ],
      changes: ['+ Store down 40 min', '~ Outbox depth grows, nothing lost', '+ Alerts: lag, gaps, verifier, counts'],
      metrics: { actor: 100, kept: '7 years', tamper: 'yes', lag: '40 min' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db(),
          outbox: outbox({ state: 'slow', tags: [t('depth 18k, safe', 'amber', 'hourglass')] }),
          relay: relay({ state: 'slow', tags: [t('retrying', 'amber', 'replay')] }),
          store: store({ sub: 'searchable 1 year', state: 'down' }),
          siem: siem({ label: 'audit monitors', sub: 'lag, gaps, verifier', tags: [t('lag 40 min', 'red', 'alert')] }),
        },
        links: {
          ...pipeline({ rs: { fail: 1 } }),
          ms: link('siem', 'relay', { style: 'beat', via: [[7, -6]] }),
        },
        flows: [
          { route: ['ua', 'ad'], rate: 1.2, back: true },
          { route: ['ao'], kind: 'write', rate: 0.8 },
          { route: ['or', 'rs'], kind: 'retry', rate: 0.4 },
          { route: ['ms'], kind: 'ping', rate: 0.5, bounce: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Audit events are business records, not debug logs: actor (and on whose behalf), action, target, time and outcome, never sampled, with denied attempts and sensitive reads included. Write them in the same transaction as the change through an outbox. Ship them to an append-only store in a separate account, chain them with hashes and publish signed anchors, archive to WORM storage with retention set by your obligations, and restrict and audit who reads them. Then monitor the pipeline for lag, gaps and failed verification.',
        'Audit logs keep records for years, while users may ask to be forgotten. Balancing the two, by logging ids rather than personal details, is part of the story **Privacy Engineering & Data Deletion**.',
      ],
      metrics: { actor: 100, kept: '7 years', tamper: 'yes', lag: '0.9 s' },
      scene: {
        entities: {
          admin: admin(),
          api: api(),
          db: db(),
          outbox: outbox(),
          relay: relay(),
          store: store({ sub: 'searchable 1 year', tags: [t('hash chained', 'green', 'hash')] }),
          worm: worm(),
          siem: siem(),
          tenantView: tenantView(),
        },
        links: {
          ...pipeline(),
          sw: link('store', 'worm'),
          ss: link('store', 'siem', { via: [[16, 6], [16, -6]] }),
          st: link('store', 'tenantView'),
        },
        flows: [...writes(), { route: ['sw'], kind: 'heavy', rate: 0.3 }, { route: ['ss'], kind: 'write', rate: 0.5 }],
      },
    },
  ],
  lessons: ['l5-outbox', 'b4-dtx-outbox-cdc', 'l3-slog-basics', 'l7-logging-production', 'l7-security-crypto', 'b7-sec-authz-models'],
  goTakeaway:
    'In Go, give audit events their own typed struct instead of reusing `log/slog` calls, so the schema is reviewed like any API. Insert them through `database/sql` in the same `*sql.Tx` as the change (a transactional outbox), and let a separate goroutine or worker relay them in order with retries and unique ids. Use `crypto/sha256` to chain entries and a scheduled verifier to check the chain against a signed, externally stored anchor. Keep `slog` for debugging: different audience, different retention, and allowed to be lossy.',
  modelNote: 'A conceptual model: retention periods, lags and counts are illustrative, packets are slowed down, and the storage products named are examples. Real retention periods come from your contracts, industry and the laws that apply to you.',
  thinking: {
    model:
      'An audit log is evidence. It must be complete (every relevant action, never sampled), attributable (a real actor, including on whose behalf), and able to survive the very people it records. Design it as if you will one day hand it to an investigator who trusts nobody.',
    questions: [
      'Which actions would we need to explain to a customer, an auditor or a court?',
      'For each one, do we capture actor, on-behalf-of, action, target, time and outcome?',
      'Can the change happen without its audit record, or the record without the change?',
      'Who could edit or delete the audit trail, and would we be able to tell?',
      'How long must we keep it, who may read it, and is reading it recorded?',
      'How would we notice the audit pipeline silently dropping events?',
    ],
    approach: [
      'List the auditable actions: money, permissions, identity, personal data, and support access.',
      'Define one typed event schema and emit it for successes, denials and sensitive reads.',
      'Write events in the change\'s transaction through an outbox, and relay them to a separate append-only store.',
      'Add tamper evidence (hash chain, signed anchors) and WORM archiving with obligation-based retention.',
      'Restrict and audit read access, expose per-tenant views, and monitor lag, gaps and verification.',
    ],
    rulesOfThumb: [
      'Never sample audit events; sample app logs instead if volume hurts.',
      'Whoever administers the system must not be able to edit its audit trail.',
      'Record field names that changed, not full values, unless an obligation requires values.',
      'If an audit event can be lost silently, assume it will be; count and compare.',
    ],
    misconceptions: [
      { myth: 'Our access logs are our audit log.', reality: 'Access logs record requests, not business actions: no actor, no target, no outcome in business terms, short retention, and they are often sampled or dropped.' },
      { myth: 'Hash chaining makes the log tamper-proof.', reality: 'It makes tampering detectable, and only if the latest hash is anchored somewhere the attacker cannot change. Prevention comes from separate accounts, append-only permissions and WORM storage.' },
    ],
    models: ['invariants-first', 'think-like-an-attacker', 'what-if-it-fails'],
  },
}
