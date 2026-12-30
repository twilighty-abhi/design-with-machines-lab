import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const browser = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'browser', x: -11, y: 0, label: 'Customer', sub: 'signs in', ...extra,
})
const api = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -2, y: -1, label: 'Login service', sub: 'Go API', go: 'http.Server', tags, ...extra,
})
const usersDb = (sub: string, tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 4, y: 3, label: 'users table', sub, tags, ...extra,
})
const bot = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -9, y: -7, count: 10, label: 'Stuffing bot', sub: 'leaked email+password',
  tags: [{ text: 'bot', icon: 'bot', tone: 'red' }], ...extra,
})
const phone = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: -9, y: 7, label: 'Customer phone', ...extra,
})
const kv = (label: string, sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: 7, y: -7, label, sub, ...extra,
})
const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const loginLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ba: link('browser', 'api', extra.ba),
  ad: link('api', 'db', extra.ad),
})
const login = (rate = 2) => ({ route: ['ba', 'ad'], rate, back: true })

const HASHED = 'pw_hash (salted, slow)'

export const story: Story = {
  id: 'authentication',
  part: 'security',
  title: 'Authentication',
  summary: 'Proving who you are: password hashing, sessions versus tokens, and a second factor.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'readable', label: 'Passwords readable if leaked', unit: 'pct', good: 'low' },
    { id: 'takeovers', label: 'Account takeovers / day', unit: 'count', good: 'low' },
    { id: 'loginMs', label: 'Login p95', unit: 'ms', good: 'low' },
    { id: 'stolen', label: 'Stolen token works for', unit: 'none', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'login request' },
    'res',
    { kind: 'mine', label: 'credential or token' },
    { kind: 'fail', label: 'rejected attempt' },
    { kind: 'msg', label: 'code, link or challenge' },
    { kind: 'write', label: 'session / token write' },
    { kind: 'slow', label: 'cracking attempt' },
  ],
  goals: [
    { text: 'Why passwords are stored as slow, salted hashes', step: 1 },
    { text: 'Credential stuffing and how to blunt it', step: 3 },
    { text: 'What a second factor stops, and what passkeys add', step: 5 },
    { text: 'Server-side sessions versus signed tokens, and revocation', step: 7 },
    { text: 'Refresh-token rotation and reuse detection after a token leak', step: 8 },
    { text: 'Letting an identity provider sign people in (OIDC)', step: 10 },
  ],
  steps: [
    {
      short: 'Plain text',
      chapter: 'problem',
      title: 'A column of real passwords',
      body: [
        'Our ticketing site has a Go login service and a `users` table. The first version saves each password exactly as typed, and login is a string compare.',
        'Then a nightly database export ends up somewhere it should not: a shared drive, a public bucket, a contractor laptop. Every password in it is readable at once. People reuse passwords, so the damage spreads to their email and bank accounts too.',
      ],
      callout: { kind: 'warn', text: 'Assume your database will leak one day. Store only what is safe to lose.' },
      metrics: { readable: 100, takeovers: 0, loginMs: 30, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser(),
          api: api(),
          db: usersDb('password: plain text', [{ text: 'readable', tone: 'red', icon: 'unlock' }]),
          thief: { kind: 'user', x: 7, y: 7, label: 'Attacker', sub: 'has the export', state: 'new', tags: [{ text: 'leak', tone: 'red', icon: 'alert' }] },
        },
        links: { ...loginLinks(), dt: link('db', 'thief', { style: 'dashed', label: 'export copied' }) },
        flows: [login(), { route: ['dt'], kind: 'mine', rate: 1.2 }],
      },
    },
    {
      short: 'Hash it',
      chapter: 'solution',
      title: 'Store a slow, salted hash',
      body: [
        'Never store the password. Store a **hash** made by a function built for passwords: **argon2id**, **scrypt** or **bcrypt**. At login, hash what was typed and compare.',
        'Each hash mixes in a random **salt**, so two people with the same password get different hashes and precomputed tables are useless. The function is slow on purpose, tuned to roughly a tenth of a second. One login barely notices; an attacker testing billions of guesses against a leaked table is slowed down enormously.',
        'Plan for upgrades from day one. The stored hash records its algorithm and cost, so when you raise the cost later, check at each successful login whether the hash is outdated and, if so, rehash the password the user just typed. And budget the CPU: at about 100 ms per hash, one core checks roughly ten logins a second.',
      ],
      callout: { kind: 'tip', text: 'Fast hashes such as SHA-256 are the wrong tool here: their speed is exactly what a password cracker wants.' },
      changes: ['~ password → pw_hash', '+ Random salt per user', '~ Login p95 30 ms → 140 ms'],
      metrics: { readable: 0, takeovers: 0, loginMs: 140, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser(),
          api: api([{ text: 'bcrypt cost 12', icon: 'hourglass' }], { load: 0.45 }),
          db: usersDb(HASHED, [{ text: 'hashed', tone: 'green', icon: 'lock' }]),
          thief: { kind: 'user', x: 7, y: 7, label: 'Attacker', sub: 'has only hashes', state: 'off', tags: [{ text: 'cracking: slow', tone: 'gray', icon: 'clock' }] },
        },
        links: { ...loginLinks(), dt: link('db', 'thief', { style: 'dashed' }) },
        flows: [login(1.6), { route: ['dt'], kind: 'slow', rate: 0.5, speed: 0.4 }],
      },
      go: {
        code: `func Register(ctx context.Context, db *sql.DB, email, password string) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx,
		"INSERT INTO users (email, pw_hash) VALUES ($1, $2)", email, hash)
	return err
}

func PasswordOK(hash []byte, password string) bool {
	return bcrypt.CompareHashAndPassword(hash, []byte(password)) == nil
}`,
        caption: '`golang.org/x/crypto/bcrypt` generates the salt and stores it inside the hash string with the cost, so one column holds everything needed to check a login later.',
        lesson: 'l5-password-hashing',
      },
    },
    {
      short: 'Stuffing',
      chapter: 'problem',
      title: 'Right passwords, wrong person',
      body: [
        'Hashing protects our table. It does nothing about passwords leaked from *other* sites. A bot loads millions of email and password pairs from old breaches and replays them against our login form.',
        'Most attempts fail. But a small share of people used the same password here, so a small share of a huge number is still hundreds of accounts a day. Each of those logins is perfectly valid as far as the server can tell. This is **credential stuffing**.',
      ],
      callout: { kind: 'insight', text: 'A correct password proves someone knows it, not that they are the owner. And because every attempt costs a slow hash, the flood also starves real customers of CPU: stuffing doubles as a denial of service.' },
      predict: {
        question: 'Hashing costs about 100 ms of CPU per attempt. What happens to the login service when a bot sends 40 times the normal login traffic?',
        hint: 'Count how many hashes one core can do per second.',
      },
      changes: ['+ Stuffing bot','~ Login traffic ×40, almost all failures', '~ Takeovers 0 → 300 / day'],
      metrics: { readable: 0, takeovers: 300, loginMs: 900, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser(),
          bot: bot(),
          api: api([{ text: 'CPU busy hashing', tone: 'red', icon: 'alert' }], { load: 0.95, state: 'hot' }),
          db: usersDb(HASHED),
        },
        links: { ...loginLinks(), bota: link('bot', 'api', { fail: 0.9 }) },
        flows: [login(1), { route: ['bota', 'ad'], rate: 5.5, pattern: ['fail', 'fail', 'fail', 'fail', 'fail', 'mine'] }],
      },
    },
    {
      short: 'Throttle',
      chapter: 'technique',
      title: 'Make every guess cost something',
      body: [
        'Defend the form itself. **Rate-limit** attempts per account and per source IP, so a bot gets a handful of tries and then `429 Too Many Requests`. When traffic looks automated, add a challenge.',
        'At sign-up and password change, reject passwords that appear in known breach lists. Score each login for risk (new device, new country, impossible travel) and ask risky ones for more proof.',
        'Avoid hard lockouts ("10 failures and the account is frozen"): they let anyone lock a real customer out on purpose. Prefer growing delays and challenges. Then watch it: graph the login failure ratio per minute and alert when it jumps, because that graph is usually where a stuffing wave shows up first.',
      ],
      callout: { kind: 'tip', text: 'Keep failure messages identical for "no such user" and "wrong password". Different wording tells the bot which emails exist.' },
      changes: ['+ Per-account and per-IP limits', '+ Breached-password check', '~ Takeovers 300 → 40 / day', '~ Login p95 900 ms → 150 ms'],
      metrics: { readable: 0, takeovers: 40, loginMs: 150, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser(),
          bot: bot({ tags: [{ text: '429 after 5 tries', tone: 'amber', icon: 'ban' }] }),
          api: api([{ text: 'rate limited', icon: 'gauge' }], { load: 0.4 }),
          db: usersDb(HASHED),
        },
        links: { ...loginLinks(), bota: link('bot', 'api', { fail: 1 }) },
        flows: [login(1.6), { route: ['bota'], kind: 'fail', rate: 2.5 }],
      },
      go: {
        code: `type loginLimiter struct {
	mu  sync.Mutex
	per map[string]*rate.Limiter
}

// Allow reports whether this account (or IP) may try again now.
func (l *loginLimiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	lim, ok := l.per[key]
	if !ok {
		// A burst of 5 tries, then one every 12 seconds.
		lim = rate.NewLimiter(rate.Every(12*time.Second), 5)
		l.per[key] = lim
	}
	return lim.Allow()
}`,
        caption: 'A token bucket per key from `golang.org/x/time/rate`. Real services keep these counters in a shared store and evict idle keys, so the limit holds across every instance.',
        lesson: 'l5-rate-limiting',
      },
    },
    {
      short: 'Second factor',
      chapter: 'solution',
      title: 'Ask for something you have',
      body: [
        '**Multi-factor authentication** asks for a second proof besides the password: a six-digit code from an authenticator app (TOTP), a push prompt on the phone, or a hardware security key.',
        'Now a replayed password alone opens nothing. The bot would also need the customer phone, which it does not have. Takeovers from stuffing drop close to zero for accounts with MFA on.',
      ],
      callout: { kind: 'warn', text: 'SMS codes are better than nothing but weaker than an app or a key: numbers can be hijacked by SIM swapping.' },
      changes: ['+ Second factor on the phone', '~ Takeovers 40 → 3 / day'],
      metrics: { readable: 0, takeovers: 3, loginMs: 160, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser(),
          phone: phone({ tags: [{ text: 'code 482 913', icon: 'key' }] }),
          bot: bot({ tags: [{ text: 'no phone', tone: 'gray', icon: 'ban' }] }),
          api: api([{ text: 'password + code', icon: 'shield', tone: 'green' }]),
          db: usersDb(HASHED),
        },
        links: { ...loginLinks(), pb: link('phone', 'browser', { style: 'dashed', label: 'one-time code' }), bota: link('bot', 'api', { fail: 1 }) },
        flows: [login(1.4), { route: ['pb'], kind: 'msg', rate: 0.6 }, { route: ['bota'], kind: 'fail', rate: 1.5 }],
      },
    },
    {
      short: 'Passkeys',
      chapter: 'case',
      title: 'Case: the look-alike login page',
      body: [
        'A text message warns of a "blocked ticket" and links to a pixel-perfect copy of our site on a similar domain. The customer types the password, then the code from the app. The fake site forwards both to us within seconds and keeps the session we hand back. Codes stop replayed passwords, not a phishing site relaying them live.',
        '**Passkeys** (WebAuthn) fix this. The device holds a private key for our exact domain and signs a fresh challenge. The look-alike domain gets no passkey from the device, so there is nothing to relay, and our server stores only public keys, which are useless to a thief.',
      ],
      callout: { kind: 'insight', text: 'Phishing resistance comes from binding the credential to the real origin, not from adding more things to type.' },
      predict: {
        question: 'The fake site forwards the password and the six-digit app code to the real site within seconds. Does the second factor stop this attack?',
        hint: 'How long is a one-time code valid, and does the code know which site the customer typed it into?',
      },
      changes: ['+ Look-alike site relaying logins', '+ Passkey: signed challenge bound to our domain', '~ Relay attack fails'],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser({ sub: 'passkey on device', tags: [{ text: 'signs challenge', icon: 'key', tone: 'green' }] }),
          fake: { kind: 'server', x: -5, y: 7, label: 'Look-alike site', sub: 'similar domain', state: 'new', tags: [{ text: 'phishing', tone: 'red', icon: 'alert' }] },
          api: api([{ text: 'stores public keys', icon: 'lock', tone: 'green' }]),
          db: usersDb('public keys only'),
        },
        links: {
          ...loginLinks(),
          bf: link('browser', 'fake', { fail: 1, style: 'dashed' }),
          fa: link('fake', 'api', { style: 'off' }),
        },
        flows: [
          { route: ['ba'], kind: 'msg', rate: 0.8, bounce: true },
          { route: ['ad'], rate: 1, back: true },
          { route: ['bf'], kind: 'fail', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Sessions',
      chapter: 'technique',
      title: 'Remember the login: a session',
      body: [
        'Nobody proves who they are on every click. After a good login the service creates a **session**: a long random id, saved in a session store with the user id and an expiry, and sent to the browser in a cookie.',
        'Each request presents the cookie; the service looks the id up. Logging out, or banning an account, is one delete in the store, and the next request is refused.',
        'Two operational facts come with it. The session store is now on every request\'s path, so its availability *is* your login availability: replicate it, and fail closed (refuse, do not wave requests through) if it is unreachable. And browsers attach cookies automatically, so state-changing requests also need cross-site request forgery protection: `SameSite` plus a CSRF token or an origin check.',
      ],
      callout: { kind: 'tip', text: 'Mark the cookie `HttpOnly` (scripts cannot read it), `Secure` (HTTPS only) and `SameSite` (not sent on most cross-site requests). Issue a new id after login so an old one cannot be planted.' },
      changes: ['+ Session store', '~ Each request: cookie → lookup', '~ Logout = delete the row'],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: 'until logout' },
      scene: {
        entities: {
          browser: browser({ sub: 'cookie: sid=…' }),
          api: api([{ text: 'look up sid', icon: 'search' }]),
          db: usersDb(HASHED),
          kv: kv('Session store', 'sid → user, expiry', { state: 'new', tags: [{ text: 'revocable', tone: 'green', icon: 'check' }] }),
        },
        links: { ...loginLinks(), ak: link('api', 'kv') },
        flows: [{ route: ['ba', 'ak'], rate: 2.5, back: true }, { route: ['ad'], kind: 'write', rate: 0.4 }],
      },
      go: {
        code: `func startSession(w http.ResponseWriter, store SessionStore, userID int64) error {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	sid := base64.RawURLEncoding.EncodeToString(b)
	if err := store.Save(sid, userID, 12*time.Hour); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "sid",
		Value:    sid,
		Path:     "/",
		MaxAge:   12 * 60 * 60,
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	})
	return nil
}`,
        caption: '256 random bits from `crypto/rand` make the id unguessable. The cookie carries only that id; everything else stays on the server, where it can be changed or deleted.',
        lesson: 'l5-sessions',
      },
    },
    {
      short: 'Signed tokens',
      chapter: 'tradeoff',
      title: 'Signed tokens, and the revocation problem',
      body: [
        'With many services, every lookup in a session store adds a network hop. A **signed token** such as a JWT carries the claims itself (user id, expiry) plus a signature. Any service holding the public key can verify it locally, with no shared store.',
        'The cost: a valid signature stays valid until the expiry. If a token leaks, you cannot "delete" it. So keep **access tokens** short-lived, minutes, and pair them with a **refresh token** that lives in a store and *can* be revoked. "Log out everywhere" deletes the refresh tokens; stolen access tokens die within minutes.',
      ],
      callout: { kind: 'warn', text: 'A JWT is signed, not encrypted: anyone can read its claims. Verify the signature with an algorithm you pin, and always check `exp`, `iss` and `aud`.' },
      changes: ['+ Short-lived access token (15 min)', '+ Revocable refresh token', '~ Services verify locally', '~ Stolen token: until logout → ≤ 15 min'],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: '≤ 15 min' },
      scene: {
        entities: {
          browser: browser({ sub: 'access + refresh token' }),
          api: api([{ text: 'issues tokens', icon: 'key' }], { label: 'Auth service' }),
          kv: kv('Refresh tokens', 'revocable', { tags: [{ text: 'revoke = delete', icon: 'ban' }] }),
          orders: { kind: 'service', x: -1, y: 7, label: 'Orders API', go: 'http.Handler', tags: [{ text: 'verifies locally', icon: 'shield' }] },
          seats: { kind: 'service', x: 7, y: 7, label: 'Seats API', go: 'http.Handler', tags: [{ text: 'verifies locally', icon: 'shield' }] },
        },
        links: {
          ba: link('browser', 'api', { style: 'dashed', label: 'refresh' }),
          ak: link('api', 'kv'),
          bo: link('browser', 'orders', { via: [[-9, 7]] }),
          os: link('orders', 'seats'),
        },
        flows: [
          { route: ['bo'], kind: 'mine', rate: 2.2, back: true },
          { route: ['bo', 'os'], kind: 'mine', rate: 0.8, back: true },
          { route: ['ba', 'ak'], kind: 'write', rate: 0.4, back: true },
        ],
      },
    },
    {
      short: 'Leaked token',
      chapter: 'case',
      title: 'Case: tokens in the request logs',
      body: [
        'A debugging change makes the request logger record every header, including `Authorization`. The logs go to a third-party log service, and an outsider gets read access to it. They now hold access tokens *and* the refresh tokens sent to `/refresh`.',
        'Short expiry handles the access tokens: they die within 15 minutes. The refresh tokens are the real prize, so **rotate** them: every refresh returns a new refresh token and retires the old one. Keep each login\'s chain as a *family*. If a retired token is ever presented again, two parties hold copies, and the server cannot tell which is the owner, so it revokes the whole family and both must sign in again.',
        'Then close the hole: redact credential headers and cookies in the logging middleware, add a test that fails if they appear, and alert on refresh attempts from a new country with an old token.',
      ],
      callout: { kind: 'tip', text: 'Treat logs, traces and crash reports as places secrets end up. Redact at the source; a log pipeline is far harder to clean after the fact.' },
      predict: {
        question: 'With rotation on, a refresh token that was already exchanged once is presented again. What should the server conclude, and what should it do?',
        hint: 'Only one legitimate client ever had that token.',
      },
      changes: ['+ Headers leaked through logs', '+ Refresh token rotation', '+ Reuse → revoke the family', '~ Credential headers redacted'],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: '≤ 15 min' },
      scene: {
        entities: {
          browser: browser({ sub: 'refresh token v3' }),
          api: api([{ text: 'reuse of v2 detected', icon: 'alert', tone: 'red' }], { label: 'Auth service' }),
          kv: kv('Refresh tokens', 'family revoked', { tags: [{ text: 'v1 → v2 → v3', icon: 'refresh' }] }),
          logs: { kind: 'log', x: 7, y: 7, label: 'Request logs', sub: 'third-party service', tags: [{ text: 'Authorization: …', tone: 'red', icon: 'eye' }] },
          thief: { kind: 'user', x: -1, y: 7, label: 'Outsider', sub: 'replays token v2', state: 'new', tags: [{ text: 'stale token', tone: 'red', icon: 'key' }] },
        },
        links: {
          ba: link('browser', 'api', { label: 'refresh' }),
          ak: link('api', 'kv'),
          al: link('api', 'logs', { via: [[7, 0]], style: 'dashed', label: 'logged headers' }),
          lt: link('logs', 'thief', { style: 'dashed' }),
          ta: link('thief', 'api', { fail: 1 }),
        },
        flows: [
          { route: ['ba', 'ak'], kind: 'write', rate: 0.6, back: true },
          { route: ['al', 'lt'], kind: 'mine', rate: 0.5 },
          { route: ['ta'], kind: 'fail', rate: 0.7 },
        ],
      },
    },
    {
      short: 'Reset link',
      chapter: 'case',
      title: 'Case: the side door called "forgot password"',
      body: [
        'Password reset can sign anyone in, so it is a login flow too, often the weakest one. Classic bugs: short or guessable reset codes, links that never expire, and a form that answers "no account with that email", which hands out a list of real customers.',
        'A sound flow: a long random token, stored only as a hash, single use, valid for about 15 minutes. The same reply whether or not the email exists. After the change, revoke every existing session and refresh token, and email the owner that it happened.',
      ],
      callout: { kind: 'tip', text: 'Treat account recovery, email change and MFA reset with the same care as login. Attackers go wherever the checks are weakest.' },
      changes: ['+ One-time reset token, 15 min', '~ Same answer for unknown emails', '+ Revoke all sessions after reset'],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: '≤ 15 min' },
      scene: {
        entities: {
          browser: browser({ sub: 'clicks reset link' }),
          phone: phone({ label: 'Customer inbox', tags: [{ text: 'expires in 15 min', icon: 'timer' }] }),
          api: api([{ text: 'single-use token', icon: 'key' }]),
          db: usersDb('reset_token_hash, expiry'),
          kv: kv('Refresh tokens', 'all revoked', { tags: [{ text: 'cleared', tone: 'amber', icon: 'refresh' }] }),
        },
        links: { ...loginLinks(), ap: link('api', 'phone', { via: [[-1, 7]], style: 'dashed', label: 'email' }), ak: link('api', 'kv') },
        flows: [login(1.2), { route: ['ap'], kind: 'msg', rate: 0.5 }, { route: ['ak'], kind: 'write', rate: 0.6 }],
      },
    },
    {
      short: 'Use an IdP',
      chapter: 'technique',
      title: 'Let an identity provider sign people in',
      body: [
        '"Sign in with …" buttons use **OpenID Connect** (OIDC), a layer on top of **OAuth 2.0**. We redirect the customer to the identity provider; they sign in there (with its MFA and passkeys); the provider redirects back with a one-time code, and our server swaps it for a signed **ID token** that says who they are.',
        'We verify the token signature, issuer, audience and expiry, then start our own session. We never see or store their password. Plain OAuth 2.0, without OIDC, is about *delegated access* ("this app may read your calendar"), not about proving identity.',
      ],
      callout: { kind: 'insight', text: 'Inside companies the same idea is single sign-on: one identity provider, many internal apps.' },
      changes: ['+ Identity provider', '~ Passwords and MFA handled there', '~ We verify an ID token, then start a session'],
      metrics: { readable: 0, takeovers: 1, loginMs: 350, stolen: '≤ 15 min' },
      scene: {
        entities: {
          browser: browser(),
          idp: { kind: 'auth', x: -6, y: -8, label: 'Identity provider', sub: 'OIDC', state: 'new', tags: [{ text: 'MFA, passkeys', icon: 'shield' }] },
          api: api([{ text: 'verify ID token', icon: 'id', tone: 'green' }], { label: 'Our Go app' }),
          kv: kv('Session store', 'our own sessions'),
          db: usersDb('no passwords', [{ text: 'nothing to leak', tone: 'green', icon: 'check' }]),
        },
        links: {
          bi: link('browser', 'idp', { via: [[-9, -7]], label: 'sign in there' }),
          ba: link('browser', 'api', { label: 'code' }),
          ai: link('api', 'idp', { style: 'dashed', label: 'code → ID token' }),
          ak: link('api', 'kv'),
          ad: link('api', 'db'),
        },
        flows: [
          { route: ['bi'], rate: 0.8, back: true },
          { route: ['ba', 'ai'], kind: 'mine', rate: 0.8, back: true },
          { route: ['ak'], kind: 'write', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Store passwords as slow, salted hashes. Blunt stuffing with rate limits, breach checks and risk scoring. Add a second factor, and prefer passkeys because they resist phishing. Remember logins with revocable sessions, or with short-lived signed tokens plus a revocable refresh token. Make reset as strong as login, and consider handing sign-in to an identity provider.',
        'Knowing *who* is calling is only half the job. Deciding what they may touch is the next story: **Authorization**.',
      ],
      metrics: { readable: 0, takeovers: 1, loginMs: 120, stolen: '≤ 15 min' },
      scene: {
        entities: {
          browser: browser({ sub: 'passkey + session' }),
          phone: phone({ tags: [{ text: 'second factor', icon: 'key' }] }),
          bot: bot({ tags: [{ text: 'rate limited', tone: 'amber', icon: 'ban' }] }),
          api: api([{ text: 'hashes, limits, MFA', icon: 'shield', tone: 'green' }]),
          db: usersDb(HASHED, [{ text: 'hashed', tone: 'green', icon: 'lock' }]),
          kv: kv('Session store', 'revocable'),
        },
        links: { ...loginLinks(), ak: link('api', 'kv'), bota: link('bot', 'api', { fail: 1 }), pb: link('phone', 'browser', { style: 'dashed' }) },
        flows: [login(1.4), { route: ['ak'], kind: 'write', rate: 0.5 }, { route: ['bota'], kind: 'fail', rate: 1 }, { route: ['pb'], kind: 'msg', rate: 0.4 }],
      },
    },
  ],
  lessons: ['l5-password-hashing', 'l5-authn-basics', 'l5-sessions', 'l5-jwt', 'b7-sec-sessions-jwt', 'b7-sec-oauth-oidc'],
  goTakeaway:
    'In Go, authentication is mostly middleware. Hash with `golang.org/x/crypto/bcrypt` (or argon2 from the same module), generate session ids and reset tokens with `crypto/rand`, and set cookies with `http.SetCookie` and the `HttpOnly`, `Secure` and `SameSite` fields. An auth middleware reads the cookie or bearer token, verifies it, and stores the user in the request context with `context.WithValue` behind an unexported key type, so handlers further down can ask who is calling. Compare secrets with `crypto/subtle.ConstantTimeCompare`, never with `==`, and keep login limits in a shared store so they hold across instances.',
  modelNote: 'A conceptual model: takeover counts, latencies and limits are illustrative, flows are slowed down, and real OIDC involves more redirects and checks (state, nonce, PKCE) than shown.',
  thinking: {
    model:
      'Authentication is a chain of proofs, and the attacker picks the weakest link: the password table, the login form, the second factor, the session cookie, the token in a log, the reset email. Every credential is a bearer secret, so for each one ask how it could be copied and how long a copy keeps working.',
    questions: [
      'What exactly is the credential at each stage (password, code, cookie, token), and where is each copy stored?',
      'If this credential leaked today, how long would it keep working, and how would we kill it?',
      'Which flows can sign someone in besides the login form (reset, email change, MFA reset, support), and are they as strong?',
      'Can the proof be relayed live by a look-alike site, or is it bound to our origin?',
      'What does one login cost us in CPU and latency, and what happens when an attacker multiplies that by forty?',
    ],
    approach: [
      'List every way an account can be entered, including recovery and support paths, not just the login form.',
      'For each stored or transmitted secret, write down where it lives (database, cookie, log, inbox) and who can read that place.',
      'Assume each one leaks: decide its lifetime and the single action that revokes it (delete a session, revoke a refresh family, rotate a key).',
      'Make guessing expensive per account and per source, and measure the failure ratio so a wave is visible.',
      'Prefer proofs that cannot be replayed or relayed (passkeys, rotated refresh tokens) over ones that only add typing.',
    ],
    rulesOfThumb: [
      'Use a slow, salted password hash (argon2id, scrypt or bcrypt); a fast hash is the wrong tool even with a salt.',
      'Revocable beats self-contained: if you use signed tokens, keep them to minutes and put revocation in the refresh token.',
      'Recovery flows deserve the same rate limits, expiries and single-use rules as login; they are a login.',
      'Identical responses for "no such user" and "wrong password" everywhere, including reset and sign-up. The exception is a deliberate product choice, such as a sign-up form that must say an email is taken: rate-limit that endpoint hard.',
    ],
    misconceptions: [
      { myth: 'A JWT is encrypted, so it is safe to put user data in it.', reality: 'A standard JWT is only signed. Anyone holding it can read the claims; the signature only stops them changing the claims.' },
      { myth: 'With MFA on, phishing no longer works.', reality: 'Codes and push prompts can be relayed by a live phishing proxy. Only origin-bound credentials such as passkeys resist that.' },
      { myth: 'Logging out instantly ends any stolen credential.', reality: 'Logging out deletes server-side sessions and refresh tokens, but a signed access token someone already copied stays valid until its expiry.' },
    ],
    models: ['think-like-an-attacker', 'blast-radius', 'where-is-the-state'],
  },
}
