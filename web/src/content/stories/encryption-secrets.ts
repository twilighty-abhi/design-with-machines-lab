import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const app = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: -10, y: 0, label: 'Patient app', sub: 'books visits', ...extra,
})
const snoop = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: -6, y: -6, label: 'On-path observer', sub: 'hotel Wi-Fi, a bad hop', tags: [{ text: 'watching', icon: 'eye', tone: 'red' }], ...extra,
})
const lb = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'lb', x: -3, y: 0, label: 'Load balancer', sub: 'public edge', tags, ...extra,
})
const api = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 3, y: 0, label: 'Booking API', sub: 'Go service', go: 'http.Server', tags, ...extra,
})
const db = (sub: string, tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 9, y: 0, label: 'visit notes db', sub, tags, ...extra,
})
const snapshot = (sub: string, tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 9, y: 6, label: 'Nightly snapshot', sub, tags, ...extra,
})
const kms = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'vault', x: 3, y: -7, label: 'KMS', sub: 'master keys never leave', tags, ...extra,
})
const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const path = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  pl: link('app', 'lb', extra.pl),
  la: link('lb', 'api', extra.la),
  ad: link('api', 'db', extra.ad),
})
const traffic = (rate = 1.8) => ({ route: ['pl', 'la', 'ad'], rate, back: true })

export const story: Story = {
  id: 'encryption-secrets',
  part: 'security',
  title: 'Encryption & Secrets',
  summary: 'TLS on the wire, encryption at rest, and keys that never live in the code.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'wire', label: 'Hops encrypted', unit: 'pct', good: 'high' },
    { id: 'rest', label: 'Stored data encrypted', unit: 'pct', good: 'high' },
    { id: 'inGit', label: 'Secrets in git', unit: 'count', good: 'low' },
    { id: 'window', label: 'A leaked secret works for', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'mine', label: 'readable data' },
    { kind: 'msg', label: 'key or secret' },
    { kind: 'write', label: 'encrypted write' },
    { kind: 'heavy', label: 'bulk copy' },
    { kind: 'fail', label: 'blocked' },
    { kind: 'ping', label: 'expiry probe' },
  ],
  goals: [
    { text: 'What TLS protects, and what it costs', step: 1 },
    { text: 'Why certificate expiry is an outage, and how to never be surprised', step: 2 },
    { text: 'Mutual TLS for traffic inside the network', step: 3 },
    { text: 'Encryption at rest with keys held elsewhere: envelope encryption', step: 6 },
    { text: 'Rotating keys and secrets, and why git is the wrong place for them', step: 8 },
    { text: 'Holding less: tokenization and end-to-end encryption', step: 10 },
  ],
  steps: [
    {
      short: 'Plain HTTP',
      chapter: 'problem',
      title: 'Every hop can read the request',
      body: [
        'A patient books a visit from a hotel Wi-Fi network. The app talks plain `http://`, so the session token and the visit reason travel as readable text through the hotel router, an ISP and several networks we do not control.',
        'Anyone on that path can read the traffic, and can also change it on the way back, for example to inject a fake login form.',
      ],
      callout: { kind: 'warn', text: 'Plain HTTP gives no privacy, no integrity and no proof that you reached the real server.' },
      predict: {
        question: 'Reading the session token and visit reason is one risk. What else can someone on the hotel network do to plain HTTP traffic?',
        hint: 'Responses travel through the same router as requests.',
      },
      metrics: { wire: 0, rest: 0, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app(),
          snoop: snoop(),
          lb: lb([{ text: 'http://', tone: 'red', icon: 'unlock' }]),
          api: api(),
          db: db('plain files on disk'),
        },
        links: { ...path(), ps: link('app', 'snoop', { style: 'dashed', label: 'copies traffic' }) },
        flows: [traffic(), { route: ['ps'], kind: 'mine', rate: 1.4 }],
      },
    },
    {
      short: 'TLS',
      chapter: 'solution',
      title: 'TLS: private, untampered, and the right server',
      body: [
        'With HTTPS, **TLS** encrypts everything between the app and our edge. In the handshake the server shows a **certificate**, signed by a certificate authority the device trusts, proving it really is our domain. Both sides then agree on fresh session keys.',
        'The observer still sees packets, but only random-looking bytes, and any change to them is detected. They can still see *which* server the app talks to and roughly how much data moves. Add HSTS so browsers refuse to fall back to plain HTTP.',
        'The cost is mostly latency, not CPU: a new TLS 1.3 connection needs one extra round trip before the first request. So reuse connections (HTTP keep-alive, HTTP/2) and the handshake is paid once, not per request.',
      ],
      callout: { kind: 'insight', text: 'TLS 1.3 key exchange gives **forward secrecy**: each connection uses fresh keys, so a server key stolen next year cannot decrypt traffic someone recorded today.' },
      changes: ['+ TLS at the load balancer', '+ Certificate, auto-renewed', '~ Observer sees ciphertext only'],
      metrics: { wire: 33, rest: 0, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'https://', tone: 'green', icon: 'lock' }] }),
          snoop: snoop({ state: 'off', tags: [{ text: 'sees noise', tone: 'gray', icon: 'eye' }] }),
          lb: lb([{ text: 'terminates TLS', icon: 'lock', tone: 'green' }]),
          api: api([{ text: 'plain inside', tone: 'amber', icon: 'unlock' }]),
          db: db('plain files on disk'),
        },
        links: { ...path({ pl: { label: 'TLS 1.3' } }), ps: link('app', 'snoop', { style: 'off' }) },
        flows: [traffic()],
      },
    },
    {
      short: 'Cert expiry',
      chapter: 'case',
      title: 'Case: the Sunday the certificate ran out',
      body: [
        'The edge certificate was bought for a year and installed by hand. The renewal reminder went to the inbox of an engineer who left in spring. At 02:10 on a Sunday it expires. Browsers show a full-page warning, and the mobile app, which rightly refuses bad certificates, fails every call. Nothing in the code changed; a date passed.',
        'The fix is automation plus watching. Issue and renew certificates with **ACME** (Let\'s Encrypt, or your cloud\'s certificate manager), so renewal happens weeks early without a human. Keep an inventory of every certificate, internal ones included, and probe each endpoint from outside: alert at 21 days left, page at 7.',
      ],
      callout: { kind: 'tip', text: 'Short-lived certificates (90 days or less) sound riskier but are safer: they force renewal to be automated and tested often, and a leaked private key is useful for less time.' },
      changes: ['+ Certificate expired 02:10', '~ Every app call fails the handshake', '+ ACME auto-renewal', '+ External expiry probe and alerts'],
      metrics: { wire: 33, rest: 0, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'handshake fails', tone: 'red', icon: 'ban' }] }),
          lb: lb([{ text: 'cert expired 02:10', tone: 'red', icon: 'clock' }], { state: 'down' }),
          api: api([{ text: 'healthy, unreachable', tone: 'amber', icon: 'alert' }]),
          db: db('plain files on disk'),
          probe: { kind: 'monitor', x: -3, y: -7, label: 'Expiry probe', sub: 'alerts at 21 days', state: 'new', tags: [{ text: 'checks notAfter', icon: 'timer' }] },
        },
        links: { ...path({ pl: { fail: 1 } }), ml: link('probe', 'lb', { style: 'beat' }) },
        flows: [{ route: ['pl'], kind: 'fail', rate: 1.6 }, { route: ['ml'], kind: 'ping', rate: 0.6, bounce: true }],
      },
      go: {
        code: `// certTimeLeft reports how long the certificate served at addr
// ("host:443") stays valid. Run it on a schedule and alert early.
func certTimeLeft(addr string) (time.Duration, error) {
	d := &net.Dialer{Timeout: 5 * time.Second}
	conn, err := tls.DialWithDialer(d, "tcp", addr, &tls.Config{})
	if err != nil {
		return 0, err // an expired or invalid cert fails here: alert too
	}
	defer conn.Close()
	leaf := conn.ConnectionState().PeerCertificates[0]
	return time.Until(leaf.NotAfter), nil
}`,
        caption: '`crypto/tls` verifies the chain and hostname during the dial, then exposes the leaf certificate. `NotAfter` is the expiry; compare it with your alert thresholds.',
        lesson: 'b7-sec-tls-mtls',
      },
    },
    {
      short: 'mTLS inside',
      chapter: 'technique',
      title: 'Trust no network, not even ours',
      body: [
        'The load balancer decrypts traffic and, in the old design, sends it on in plain text because "the inside is safe". Then one compromised machine inside can read every request, and any process can call the database pretending to be the API.',
        'Under **zero trust**, every hop is encrypted and every caller proves who it is. With **mutual TLS** both sides present certificates: the API checks the balancer\'s certificate, the database checks the API\'s. A service mesh or platform usually issues and rotates these short-lived certificates.',
      ],
      callout: { kind: 'insight', text: 'mTLS gives each service an identity, which authorization rules can then use: only the Booking API may call the notes database.' },
      changes: ['+ mTLS on every internal hop', '+ Short-lived service certificates', '~ Hops encrypted 33% → 100%'],
      metrics: { wire: 100, rest: 0, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'https://', tone: 'green', icon: 'lock' }] }),
          lb: lb([{ text: 'mTLS onward', icon: 'lock', tone: 'green' }]),
          api: api([{ text: 'client cert: lb', icon: 'id', tone: 'green' }]),
          db: db('plain files on disk', [{ text: 'client cert: api', icon: 'id', tone: 'green' }]),
          rogue: { kind: 'server', x: 3, y: 9, label: 'Compromised VM', state: 'new', tags: [{ text: 'no valid cert', tone: 'red', icon: 'ban' }] },
        },
        links: { ...path({ la: { label: 'mTLS' }, ad: { label: 'mTLS' } }), rd: link('rogue', 'db', { via: [[9, 9]], fail: 1 }) },
        flows: [traffic(), { route: ['rd'], kind: 'fail', rate: 0.7 }],
      },
      go: {
        code: `pool := x509.NewCertPool()
if !pool.AppendCertsFromPEM(caPEM) {
	return errors.New("no CA certificates found")
}
srv := &http.Server{
	Addr:    ":9443",
	Handler: mux,
	TLSConfig: &tls.Config{
		MinVersion: tls.VersionTLS13,
		ClientCAs:  pool,
		ClientAuth: tls.RequireAndVerifyClientCert,
	},
}
return srv.ListenAndServeTLS("server.crt", "server.key")`,
        caption: '`crypto/tls` does mutual TLS in the standard library: callers without a certificate signed by our internal CA fail the handshake before any handler runs.',
        lesson: 'b7-sec-tls-mtls',
      },
    },
    {
      short: 'Snapshot leak',
      chapter: 'problem',
      title: 'The copy that left the building',
      body: [
        'Every hop is encrypted now. Then someone shares a database snapshot with the wrong cloud account while debugging, and an outsider copies it.',
        'Encryption in transit does nothing here. The snapshot holds every patient name and visit note, readable by anyone who opens it.',
      ],
      callout: { kind: 'warn', text: 'Data spends far more time sitting on disks, in backups and in exports than travelling on wires.' },
      predict: {
        question: 'Every network hop now uses TLS or mTLS. Does that protect a database snapshot shared with the wrong cloud account?',
        hint: 'Where does the data sit while nobody is sending it anywhere?',
      },
      changes: ['+ Snapshot shared by mistake', '~ All notes readable outside'],
      metrics: { wire: 100, rest: 0, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app(),
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api(),
          db: db('plain files on disk'),
          snapshot: snapshot('readable', [{ text: 'shared by mistake', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          thief: { kind: 'user', x: 3, y: 6, label: 'Outsider', sub: 'downloads it', state: 'new' },
        },
        links: { ...path(), ds: link('db', 'snapshot', { style: 'dashed' }), st: link('snapshot', 'thief') },
        flows: [traffic(1.4), { route: ['ds', 'st'], kind: 'heavy', rate: 1 }],
      },
    },
    {
      short: 'At rest',
      chapter: 'solution',
      title: 'Encrypt at rest, keep the key elsewhere',
      body: [
        'Encrypt disks, database files, snapshots and exports. The hard part is the key: if it sits next to the data, a thief copies both. So keys live in a **key management service** (KMS), which keeps master keys inside itself and only performs operations with them.',
        'Disk encryption protects lost drives and stolen snapshots. For the most sensitive columns, such as visit notes, the app can also encrypt fields itself, so even someone with database access sees ciphertext.',
      ],
      changes: ['+ KMS holds master keys', '+ Disks, snapshots, exports encrypted', '~ Stored data encrypted 0% → 100%'],
      metrics: { wire: 100, rest: 100, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app(),
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api(),
          db: db('encrypted at rest', [{ text: 'ciphertext', tone: 'green', icon: 'lock' }]),
          snapshot: snapshot('encrypted', [{ text: 'useless alone', tone: 'green', icon: 'lock' }]),
          kms: kms([{ text: 'keys live here', icon: 'key' }], { state: 'new' }),
          thief: { kind: 'user', x: 3, y: 6, label: 'Outsider', sub: 'gets ciphertext', state: 'off' },
        },
        links: { ...path(), ds: link('db', 'snapshot', { style: 'dashed' }), st: link('snapshot', 'thief'), ak: link('api', 'kms') },
        flows: [traffic(1.4), { route: ['ds'], kind: 'write', rate: 0.5 }, { route: ['ak'], kind: 'msg', rate: 0.5, bounce: true }],
      },
    },
    {
      short: 'Envelope',
      chapter: 'technique',
      title: 'Envelope encryption: keys that lock keys',
      body: [
        'Sending every record to the KMS would be slow. Instead, the API makes a random **data key** (DEK), encrypts the note with it locally, then asks the KMS to encrypt the data key with a master key (KEK). It stores the *wrapped* data key next to the ciphertext and forgets the plain one.',
        'To read, it asks the KMS to unwrap the data key, then decrypts locally. Every unwrap goes through the KMS, so every use is logged, and revoking the API\'s permission on the master key locks the data instantly.',
        'That also makes the KMS a dependency on the read path. If it is slow, reads are slow; if it is unreachable, nobody can read notes. Cache unwrapped data keys in memory for a few minutes, watch the KMS request quota and latency like any other dependency, and never delete a master key without a waiting period: deleting it destroys every record it protects.',
      ],
      callout: { kind: 'tip', text: 'Use authenticated encryption (AES-GCM or ChaCha20-Poly1305) from a vetted library. Never invent your own scheme or reuse a nonce with the same key.' },
      changes: ['+ One data key per record', '+ Wrapped key stored beside ciphertext', '~ KMS called once per key, not per byte'],
      metrics: { wire: 100, rest: 100, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app(),
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api([{ text: 'encrypts with DEK', icon: 'lock' }]),
          db: db('ciphertext + wrapped DEK', [{ text: 'field-level', icon: 'layers', tone: 'green' }]),
          kms: kms([{ text: 'wrap / unwrap DEK', icon: 'key' }, { text: 'every use logged', icon: 'eye' }]),
        },
        links: { ...path(), ak: link('api', 'kms', { label: 'wrap DEK' }) },
        flows: [{ route: ['pl', 'la'], rate: 1.4, back: true }, { route: ['ad'], kind: 'write', rate: 1.4 }, { route: ['ak'], kind: 'msg', rate: 0.9, bounce: true }],
      },
      go: {
        code: `// seal encrypts one record with its own 32-byte data key (AES-256-GCM).
func seal(dek, plaintext []byte) ([]byte, error) {
	block, err := aes.NewCipher(dek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	// Result: nonce followed by ciphertext and authentication tag.
	return gcm.Seal(nonce, nonce, plaintext, nil), nil
}`,
        caption: '`crypto/aes` and `crypto/cipher` do the local part. The DEK itself is never stored in plain form: only the copy the KMS wrapped is saved next to this output.',
        lesson: 'l7-security-crypto',
      },
    },
    {
      short: 'Rotate',
      chapter: 'technique',
      title: 'Rotate keys without touching the data',
      body: [
        'Keys should change on a schedule, and at once if one may have leaked. Re-encrypting terabytes of notes would take days.',
        'Envelope encryption makes rotation cheap. Create a new master key version in the KMS and **re-wrap** each small data key with it. The notes are never re-encrypted. New records simply use the new version, and the old version stays available for unwrapping until nothing depends on it.',
        'Know what re-wrapping does not fix. It retires an old master key; it does not help if the *data keys* themselves may have leaked, for example from a memory dump of the API. Then the affected records must be re-encrypted with new data keys. The same property runs the other way as a feature: destroying one customer\'s data key makes their records unreadable everywhere, backups included (**crypto-shredding**).',
      ],
      predict: {
        question: 'The master key rotates every year. Do the terabytes of visit notes have to be decrypted and re-encrypted each time?',
        hint: 'What does the master key actually encrypt?',
      },
      changes: ['+ Master key v2', '~ Data keys re-wrapped, notes untouched', '~ v1 kept for unwrap only'],
      metrics: { wire: 100, rest: 100, inGit: 3, window: 'forever' },
      scene: {
        entities: {
          app: app(),
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api([{ text: 're-wrap job', icon: 'refresh' }]),
          db: db('ciphertext unchanged', [{ text: 'DEKs re-wrapped', icon: 'refresh', tone: 'green' }]),
          kms: kms([{ text: 'KEK v1 → v2', icon: 'refresh', tone: 'green' }]),
        },
        links: { ...path(), ak: link('api', 'kms', { label: 're-wrap' }) },
        flows: [traffic(1.2), { route: ['ak'], kind: 'msg', rate: 1.6, bounce: true }],
      },
    },
    {
      short: 'Key in git',
      chapter: 'case',
      title: 'Case: the SMS key in a commit',
      body: [
        'To test reminder texts, a developer pastes the SMS provider\'s API key into a Go file and pushes. The repository is public. Automated scanners watch public pushes, and the key is being used to send spam within minutes.',
        'Deleting the line in the next commit does not help: the key is in git history and in every clone. The only real fix is to **revoke** it at the provider and issue a new one, then check what it was used for.',
      ],
      callout: { kind: 'warn', text: 'Environment files, CI logs, container images and crash reports leak secrets the same way. Scan all of them.' },
      predict: {
        question: 'The developer notices and deletes the key in the very next commit. Is the leak over?',
        hint: 'Think about git history, forks and clones, and how fast scanners read public pushes.',
      },
      changes: ['+ API key committed', '+ Scanners find it in minutes', '~ Revoke and replace'],
      metrics: { wire: 100, rest: 100, inGit: 4, window: 'until revoked' },
      scene: {
        entities: {
          dev: { kind: 'user', x: -10, y: 0, label: 'Developer', sub: 'git push' },
          repo: { kind: 'ci', x: -2, y: 0, label: 'Public repo', sub: 'key in history', state: 'hot', tags: [{ text: 'secret exposed', tone: 'red', icon: 'alert' }] },
          bots: { kind: 'users', x: -3, y: -7, count: 6, label: 'Key scanners', tags: [{ text: 'bots', icon: 'bot', tone: 'red' }] },
          sms: { kind: 'service', x: 6, y: -7, label: 'SMS provider', sub: 'billed per text', state: 'hot', load: 0.95 },
          api: api(),
        },
        links: {
          dr: link('dev', 'repo', { label: 'git push' }),
          rb: link('repo', 'bots'),
          bs: link('bots', 'sms'),
          as: link('api', 'sms', { via: [[3, -7]], style: 'dashed' }),
        },
        flows: [{ route: ['dr'], kind: 'msg', rate: 0.5 }, { route: ['rb', 'bs'], kind: 'msg', rate: 2.5 }, { route: ['as'], rate: 0.4 }],
      },
    },
    {
      short: 'Secrets mgr',
      chapter: 'solution',
      title: 'A secrets manager, and secrets that expire',
      body: [
        'Keep secrets out of code, images and git. At startup the service proves its own **workload identity** to a **secrets manager** and gets only the secrets it needs. Often the platform mounts them as files.',
        'Rotate them on a schedule. Better still, ask for **dynamic credentials**: a database login created for this instance that expires in an hour. A leaked one is useless by lunch. A secret scanner in CI blocks commits that look like keys.',
      ],
      callout: { kind: 'tip', text: 'Never log secrets, and do not print your config at startup. Wrap secret values in a type whose `String` method returns "REDACTED".' },
      changes: ['+ Secrets manager', '+ Short-lived database credentials', '+ Secret scanning in CI', '~ Secrets in git 4 → 0'],
      metrics: { wire: 100, rest: 100, inGit: 0, window: '≤ 1 h' },
      scene: {
        entities: {
          app: app(),
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api([{ text: 'fetches at start', icon: 'key' }]),
          db: db('ciphertext + wrapped DEK', [{ text: 'creds expire 1 h', icon: 'timer' }]),
          vault: { kind: 'vault', x: 9, y: -11, label: 'Secrets manager', sub: 'per-service access', state: 'new', tags: [{ text: 'rotates', icon: 'refresh', tone: 'green' }] },
          kms: kms(),
        },
        links: { ...path(), av: link('api', 'vault', { via: [[6, 0], [6, -11]] }), ak: link('api', 'kms') },
        flows: [traffic(1.4), { route: ['av'], kind: 'msg', rate: 0.5, bounce: true }],
      },
      go: {
        code: `// loadSecret reads a secret the platform mounted as a file,
// for example /run/secrets/db-password. Nothing lives in code or git.
func loadSecret(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read secret %s: %w", path, err)
	}
	return strings.TrimSpace(string(b)), nil
}

type Secret string

// String keeps secrets out of logs and %v output.
func (Secret) String() string { return "REDACTED" }`,
        caption: 'Reading a mounted file keeps the binary free of secrets. A `Secret` type with a `String` method stops accidental `slog` or `fmt` output from printing it.',
        lesson: 'b7-sec-secrets',
      },
    },
    {
      short: 'Hold less',
      chapter: 'insight',
      title: 'The safest data is data you do not hold',
      body: [
        'Card numbers carry strict rules (PCI DSS) for every system that stores or even sees them. So do not hold them: the app sends the card straight to the payment provider, which returns a **token**. Our database, logs and analytics only ever see the token, which is worthless outside that provider.',
        'For private messages between patient and doctor, **end-to-end encryption** goes further: devices encrypt for each other, and our servers store and forward ciphertext they cannot read. A breach of our servers reveals nothing readable.',
      ],
      callout: { kind: 'insight', text: 'Also delete what you no longer need. Old exports and forgotten logs leak just as well as live tables.' },
      changes: ['+ Payment provider tokenizes cards', '+ End-to-end encrypted messages', '~ Servers never see card numbers'],
      metrics: { wire: 100, rest: 100, inGit: 0, window: '≤ 1 h' },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'card → provider', icon: 'shield' }] }),
          pay: { kind: 'service', x: -12, y: -7, label: 'Payment provider', sub: 'stores the card', tags: [{ text: 'returns tok_…', icon: 'key' }] },
          lb: lb([{ text: 'TLS', icon: 'lock' }]),
          api: api([{ text: 'sees tokens only', icon: 'check', tone: 'green' }]),
          db: db('tokens, no card numbers'),
          doctor: { kind: 'phone', x: 10, y: 7, label: 'Doctor app', tags: [{ text: 'decrypts locally', icon: 'lock', tone: 'green' }] },
        },
        links: {
          ...path(),
          pp: link('app', 'pay', { label: 'card' }),
          ad2: link('api', 'doctor', { via: [[3, 7]], style: 'dashed', label: 'ciphertext' }),
        },
        flows: [traffic(1.2), { route: ['pp'], kind: 'mine', rate: 0.6, back: true }, { route: ['pl', 'la', 'ad2'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Use TLS at the edge and mutual TLS inside, with certificates that renew themselves and an expiry probe that watches them. Encrypt data at rest and keep keys in a KMS, using envelope encryption so rotation means re-wrapping small data keys. Keep secrets in a secrets manager, prefer short-lived credentials, scan for leaks, and revoke anything that ever touched git. Hold as little sensitive data as you can.',
        'Secret scanning, signed artifacts and safe rollouts all live in one place, the delivery pipeline. That is the story **CI/CD & Deployments**.',
      ],
      metrics: { wire: 100, rest: 100, inGit: 0, window: '≤ 1 h' },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'https://', tone: 'green', icon: 'lock' }] }),
          lb: lb([{ text: 'TLS + mTLS', icon: 'lock', tone: 'green' }]),
          api: api([{ text: 'secrets fetched', icon: 'key' }]),
          db: db('encrypted at rest', [{ text: 'ciphertext', tone: 'green', icon: 'lock' }]),
          snapshot: snapshot('encrypted'),
          kms: kms(),
          vault: { kind: 'vault', x: 9, y: -11, label: 'Secrets manager', sub: 'per-service access' },
        },
        links: {
          ...path({ la: { label: 'mTLS' }, ad: { label: 'mTLS' } }),
          ds: link('db', 'snapshot', { style: 'dashed' }),
          ak: link('api', 'kms'),
          av: link('api', 'vault', { via: [[6, 0], [6, -11]] }),
        },
        flows: [traffic(1.6), { route: ['ak'], kind: 'msg', rate: 0.5, bounce: true }, { route: ['ds'], kind: 'write', rate: 0.4 }],
      },
    },
  ],
  lessons: ['b1-web-tls', 'b7-sec-tls-mtls', 'b7-sec-secrets', 'l7-security-crypto', 'b6-k8s-config-probes'],
  goTakeaway:
    'Go ships the pieces in the standard library: `crypto/tls` for HTTPS and mutual TLS (set `MinVersion` and, for mTLS, `ClientCAs` with `RequireAndVerifyClientCert`), `crypto/aes` with `crypto/cipher.NewGCM` for authenticated encryption, and `crypto/rand` for keys and nonces. Wrap data keys with your cloud KMS client rather than storing master keys yourself, read secrets from mounted files or a secrets manager at startup, and give secret values a type whose `String` method hides them, so a stray `slog` call cannot leak one.',
  modelNote: 'A conceptual model: percentages and timings are illustrative, packets are slowed down, and real KMS and secrets-manager calls involve authentication, caching and retries not drawn here.',
  thinking: {
    model:
      'Encryption does not remove a secret; it moves the problem to a smaller one, the key. So for any data, ask where it sits or travels, who could read that place, and where the key that protects it lives. If the key sits next to the data, nothing was protected.',
    questions: [
      'Where does this data exist: on which wires, disks, backups, exports, logs and caches?',
      'For each of those places, who could read it, and is the data encrypted there?',
      'Where is the key, who can use it, and is every use logged?',
      'If a key or secret leaked today, how would we know, how fast could we revoke it, and what would still be exposed?',
      'What breaks when the encryption machinery fails: an expired certificate, a KMS outage, a deleted key?',
      'Do we need to hold this data at all, or can a provider or the user\'s device hold it instead?',
    ],
    approach: [
      'Draw the data\'s path and resting places, then mark each one encrypted or plain.',
      'Encrypt the wire (TLS at the edge, mTLS inside) and the rest (disks, snapshots, fields), with keys in a KMS, not beside the data.',
      'Give every secret an owner, a lifetime and a rotation path; prefer credentials that expire on their own.',
      'Treat the crypto as a dependency: monitor certificate expiry, KMS latency and quotas, and rehearse a rotation.',
      'Shrink what you hold: tokenize payment data, encrypt end to end where the server need not read, delete what is no longer needed.',
    ],
    rulesOfThumb: [
      'Use vetted libraries and authenticated encryption (AES-GCM, ChaCha20-Poly1305); never design your own scheme.',
      'A secret that touched git, a log or a ticket is leaked: revoke and replace it, then investigate. Deleting the line is not a fix.',
      'Automate every renewal and rotation; anything done by hand once a year will eventually be forgotten.',
      'Disk encryption protects lost media and stolen snapshots, not a compromised app; for that, encrypt sensitive fields in the app.',
    ],
    misconceptions: [
      { myth: 'Our data is encrypted at rest, so a breach of the app would not expose it.', reality: 'The app can decrypt by design. Disk and database encryption stop someone who steals the media or a snapshot, not an attacker who controls the running service.' },
      { myth: 'Base64 or hashing hides a secret well enough.', reality: 'Base64 is an encoding anyone can reverse. A plain hash is one-way but cannot be decrypted when you need the value back, and a fast hash of a guessable value is easy to crack.' },
    ],
    models: ['think-like-an-attacker', 'blast-radius', 'what-if-it-fails'],
  },
}
