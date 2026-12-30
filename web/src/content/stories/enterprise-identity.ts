import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const t = (text: string, tone?: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const emp = (x: E = {}): SceneEntity => ({ kind: 'browser', x: -12, y: 0, label: 'Kestrel employee', sub: '4,000 seats', ...x })
const app = (x: E = {}): SceneEntity => ({ kind: 'server', x: -5, y: 0, label: 'Tasks app', sub: 'our Go SaaS', go: 'http.Server', ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 2, y: 0, label: 'tenants & users db', ...x })
const sessions = (x: E = {}): SceneEntity => ({ kind: 'kv', x: 4, y: 7, label: 'session store', sub: 'revocable sessions', ...x })
const idp = (x: E = {}): SceneEntity => ({ kind: 'auth', x: -4, y: -8, label: 'Kestrel IdP', sub: 'company directory', ...x })
const scim = (x: E = {}): SceneEntity => ({ kind: 'service', x: 6, y: -9, label: 'SCIM endpoint', sub: '/scim/v2/Users', ...x })
const leaver = (x: E = {}): SceneEntity => ({ kind: 'user', x: -12, y: -7, label: 'Dev, left in March', sub: 'disabled in the IdP', ...x })
// leaver / passkey user → app: down its own column so it never shares the employee → IdP wire
const sideRoute: [number, number][] = [[-8.5, -7], [-8.5, 0]]
const integ = (x: E = {}): SceneEntity => ({ kind: 'worker', x: -14, y: 10.5, label: 'payroll sync', sub: 'Kestrel\'s nightly job', ...x })
const audit = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: 11, y: -7, label: 'audit log', sub: 'who, what, when', ...x })

const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const core = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ea: link('emp', 'app', extra.ea),
  ad: link('app', 'db', extra.ad),
})
const sso = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ...core(extra),
  ei: link('emp', 'idp', { style: 'dashed', label: 'redirect', ...extra.ei }),
  as: link('app', 'sessions', extra.as),
})
const ssoFlows = (rate = 0.7) => [
  { route: ['ea', 'ad'], rate: 1.2, back: true },
  { route: ['ei'], kind: 'mine' as const, rate, bounce: true },
  { route: ['as'], kind: 'write' as const, rate: 0.5 },
]

export const story: Story = {
  id: 'enterprise-identity',
  part: 'security',
  title: 'Enterprise Identity: SSO & Provisioning',
  summary: 'B2B sign-in with SAML and OIDC, SCIM provisioning, passkeys, and API keys with a lifecycle.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'after', label: 'Access after leaving', unit: 'none', good: 'low' },
    { id: 'sso', label: 'Kestrel seats on SSO', unit: 'pct', good: 'high' },
    { id: 'pw', label: 'Passwords we store', unit: 'count', good: 'low' },
    { id: 'plain', label: 'Usable keys in our db', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'mine', label: 'signed assertion / token' },
    { kind: 'write', label: 'provisioning change' },
    { kind: 'msg', label: 'API key call' },
    { kind: 'ping', label: 'passkey challenge' },
    { kind: 'fail', label: 'refused' },
  ],
  goals: [
    { text: 'Why enterprise customers want sign-in to stay with their own IdP', step: 1 },
    { text: 'How SAML and OIDC sign-ins are verified, and their sharp edges', step: 3 },
    { text: 'Why just-in-time accounts leave ghosts, and how SCIM removes them', step: 5 },
    { text: 'Passkeys: phishing-resistant sign-in with no shared secret', step: 6 },
    { text: 'API keys with scopes, hashing at rest, rotation and last-used', step: 8 },
    { text: 'Service accounts so integrations do not belong to people', step: 9 },
  ],
  steps: [
    {
      short: 'Passwords',
      chapter: 'problem',
      title: 'A password per app, and nobody leaves',
      body: [
        'Kestrel, a 4,000-person company, wants to buy our task-tracking app. Today each employee would create a local password with us. Kestrel\'s security team has three objections: passwords they cannot enforce policy on, no MFA they control, and no way to cut access when someone leaves.',
        'The last one is the real risk. Dev left Kestrel in March and was disabled in Kestrel\'s directory within the hour. Our app never heard about it. His password still works, and he can still read every project.',
      ],
      callout: { kind: 'warn', text: 'Enterprise security questionnaires almost always ask: do you support SSO, and do you support automatic deprovisioning? "Not yet" often ends the deal.' },
      predict: {
        question: 'Dev was disabled in Kestrel\'s company directory. Can he still sign in to our app?',
        hint: 'Does our app ever ask Kestrel\'s directory anything?',
      },
      metrics: { after: 'forever', sso: 0, pw: 4000, plain: 1200 },
      scene: {
        entities: {
          emp: emp({ tags: [t('local password', 'amber', 'key')] }),
          app: app(),
          db: db({ sub: '4,000 password hashes' }),
          idp: idp({ state: 'off', tags: [t('not connected', 'gray', 'ban')] }),
          leaver: leaver({ state: 'hot', tags: [t('still signs in', 'red', 'unlock')] }),
        },
        links: { ...core(), la: link('leaver', 'app', { via: sideRoute }) },
        flows: [{ route: ['ea', 'ad'], rate: 1.2, back: true }, { route: ['la', 'ad'], rate: 0.6, back: true }],
      },
    },
    {
      short: 'SSO',
      chapter: 'solution',
      title: 'Single sign-on: let the company vouch for its people',
      body: [
        'With **SSO**, Kestrel\'s identity provider (their IdP, such as Okta or Microsoft Entra ID) authenticates the employee, with Kestrel\'s password rules and MFA. Our app becomes a *service provider* or *relying party*: it trusts a signed statement from that IdP and then creates its own session.',
        'Sign-in starts with the email. We look up which tenant owns `kestrel.example` and redirect the browser to that tenant\'s IdP. Only route a domain to an IdP after the tenant proves they own it, for example with a DNS TXT record. Otherwise anyone could claim `gmail.com` and capture other people\'s sign-ins.',
        'Each tenant gets an SSO connection record: protocol, IdP metadata or issuer, certificates or client id, and an enforcement switch so Kestrel can require SSO and disable passwords for its users.',
      ],
      changes: ['+ Per-tenant SSO connection', '+ Verified email domain', '+ Our own session after the IdP vouches', '− Local passwords for Kestrel'],
      metrics: { after: 'forever', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          emp: emp({ tags: [t('SSO via Kestrel', 'green', 'shield')] }),
          app: app({ tags: [t('domain → tenant', 'blue', 'globe')] }),
          db: db({ sub: 'SSO connections' }),
          sessions: sessions({ state: 'new' }),
          idp: idp({ state: 'new', tags: [t('MFA, policies', 'green', 'shield')] }),
        },
        links: sso(),
        flows: ssoFlows(),
      },
    },
    {
      short: 'SAML',
      chapter: 'technique',
      title: 'SAML: a signed XML statement through the browser',
      body: [
        'SAML 2.0 is older and still everywhere in enterprises. The IdP builds an XML **assertion** ("this is user X, with these attributes, for service Y, valid for a few minutes"), signs it, and the browser posts it to our **ACS URL** (assertion consumer service).',
        'We verify all of it: the signature against the certificate configured for *that tenant*, the audience is us, the recipient is our ACS URL, the time window, and that the response answers a request we actually sent. Remember assertion ids until they expire, so a captured assertion cannot be replayed.',
      ],
      callout: { kind: 'warn', text: 'XML signature handling has a long history of bypass bugs, such as signature wrapping. Use a well-maintained SAML library, keep it patched, and never parse assertions by hand.' },
      changes: ['+ Per-tenant IdP certificate', '+ Checks: signature, audience, time, replay', '~ Browser carries the assertion'],
      metrics: { after: 'forever', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          emp: emp({ tags: [t('POST to ACS', 'blue', 'file')] }),
          app: app({ tags: [t('verify sig + audience', 'green', 'check'), t('reject replays', 'green', 'replay')] }),
          db: db({ sub: 'SSO connections' }),
          sessions: sessions(),
          idp: idp({ tags: [t('signs XML assertion', 'blue', 'key')] }),
        },
        links: sso({ ei: { label: 'SAML assertion' } }),
        flows: [...ssoFlows(1), { route: ['ea'], kind: 'mine', rate: 0.6 }],
      },
    },
    {
      short: 'OIDC',
      chapter: 'technique',
      title: 'OIDC: the code flow and an ID token',
      body: [
        'OpenID Connect sits on OAuth 2.0 and uses JSON instead of XML. The browser is redirected to the IdP and comes back with a short-lived **code**. Our server exchanges the code for tokens directly with the IdP (with PKCE, and its client secret), so tokens never pass through the browser\'s URL.',
        'The **ID token** is a signed JWT. Check its signature against the keys the IdP publishes (found through its `/.well-known/openid-configuration` document), the issuer, the audience (our client id), the expiry, and the `nonce` we generated for this sign-in. Then identify the user by **issuer plus subject**, not by email: emails get renamed and reused.',
      ],
      changes: ['+ Code exchanged server-side, with PKCE', '+ ID token verified via JWKS', '~ Users keyed on issuer + sub'],
      metrics: { after: 'forever', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          emp: emp({ tags: [t('?code=…', 'blue', 'key')] }),
          app: app({ tags: [t('verify ID token', 'green', 'check')] }),
          db: db({ sub: 'users by (iss, sub)' }),
          sessions: sessions(),
          idp: idp({ tags: [t('JWKS published', 'blue', 'key')] }),
        },
        links: { ...sso({ ei: { label: 'code' } }), ai: link('app', 'idp', { label: 'code → tokens' }) },
        flows: [...ssoFlows(), { route: ['ai'], kind: 'mine', rate: 0.7, back: true }],
      },
      go: {
        code: `// verifyLogin checks the ID token a tenant's IdP returned after the code exchange.
func verifyLogin(ctx context.Context, p *oidc.Provider, c Connection, raw, nonce string) (Identity, error) {
	v := p.Verifier(&oidc.Config{ClientID: c.ClientID})
	tok, err := v.Verify(ctx, raw) // signature (JWKS), iss, aud, exp
	if err != nil {
		return Identity{}, err
	}
	if tok.Nonce != nonce {
		return Identity{}, errors.New("nonce mismatch")
	}
	var claims struct {
		Email string \`json:"email"\`
	}
	if err := tok.Claims(&claims); err != nil {
		return Identity{}, err
	}
	// Key the account on issuer + subject; an email address can be reassigned.
	return Identity{Issuer: tok.Issuer, Subject: tok.Subject, Email: claims.Email}, nil
}`,
        caption: 'Uses `github.com/coreos/go-oidc/v3/oidc` with `golang.org/x/oauth2` for the code exchange. Build one `*oidc.Provider` per tenant connection and cache it: creating it fetches the discovery document and keys.',
        lesson: 'b7-sec-oauth-oidc',
      },
    },
    {
      short: 'Ghosts',
      chapter: 'problem',
      title: 'Just-in-time accounts leave ghosts behind',
      body: [
        'Our first SSO release creates users **just in time**: the first successful sign-in creates the account. Neat, but it only ever adds. When Kestrel disables Dev in the IdP, he cannot start a *new* sign-in. Everything he already holds keeps working: a session cookie valid for 30 days, and a personal API token he created for a script.',
        'There is a second gap. Kestrel moves people between teams in its directory, but our roles only change when the person next signs in, if ever. A contractor who should have lost access to the finance project keeps it.',
      ],
      predict: {
        question: 'Dev is disabled in the IdP, so new SSO sign-ins fail. Which of his existing credentials still work in our app?',
        hint: 'What did he receive from us before he left, not from the IdP?',
      },
      changes: ['+ JIT accounts on first sign-in', '~ IdP disables Dev', '~ His session and API token still work'],
      metrics: { after: '30+ days', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          emp: emp(),
          app: app({ tags: [t('JIT: create only', 'amber', 'users')] }),
          db: db({ sub: 'users by (iss, sub)' }),
          sessions: sessions({ tags: [t('Dev: 30-day cookie', 'red', 'clock')] }),
          idp: idp({ tags: [t('Dev disabled', 'gray', 'ban')] }),
          leaver: leaver({ state: 'hot', tags: [t('old session works', 'red', 'unlock'), t('API token works', 'red', 'key')] }),
        },
        links: { ...sso(), li: link('leaver', 'idp', { fail: 1 }), la: link('leaver', 'app', { via: sideRoute }) },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['li'], kind: 'fail', rate: 0.6 }, { route: ['la', 'ad'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'SCIM',
      chapter: 'technique',
      title: 'SCIM: the IdP tells us about joiners, movers and leavers',
      body: [
        '**SCIM 2.0** is a standard REST API for provisioning. We expose `/scim/v2/Users` and `/scim/v2/Groups`; Kestrel\'s IdP calls it with a per-tenant bearer token whenever its directory changes. Joiners are created before their first sign-in, group changes update roles, and leavers arrive as `active: false` or a delete.',
        'Deactivation must do more than flip a flag: delete the user\'s sessions, revoke their personal API keys, and hand their owned objects to a manager. IdPs retry and send events in batches, so every handler is **idempotent**, and different IdPs send slightly different payloads, so test against each one you support.',
      ],
      callout: { kind: 'insight', text: 'Deprovisioning only works if sessions are revocable. Long-lived self-contained tokens with no server-side check cannot be cut off early; keep session lifetimes short or keep sessions in a store you can delete from.' },
      changes: ['+ SCIM Users and Groups endpoints', '+ Groups map to roles', '+ Deactivate: sessions, keys, ownership', '~ Access after leaving: minutes'],
      metrics: { after: '< 5 min', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          emp: emp(),
          app: app(),
          db: db({ sub: 'users, groups → roles' }),
          sessions: sessions({ tags: [t('Dev\'s sessions gone', 'green', 'check')] }),
          idp: idp({ tags: [t('pushes changes', 'blue', 'refresh')] }),
          scim: scim({ state: 'new', tags: [t('idempotent', 'green', 'check')] }),
          leaver: leaver({ state: 'off', tags: [t('refused', 'gray', 'ban')] }),
        },
        links: {
          ...sso(),
          is: link('idp', 'scim', { label: 'PATCH active=false' }),
          sd: link('scim', 'db'),
          la: link('leaver', 'app', { fail: 1, via: sideRoute }),
        },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['is', 'sd'], kind: 'write', rate: 0.8 }, { route: ['la'], kind: 'fail', rate: 0.5 }],
      },
      go: {
        code: `// deactivate runs when the IdP sends active=false over SCIM. It is idempotent:
// IdPs retry, and a second call changes nothing.
func (s *Service) deactivate(ctx context.Context, tenantID, userID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{
		\`UPDATE users SET active = false WHERE tenant_id = $1 AND id = $2\`,
		\`DELETE FROM sessions WHERE tenant_id = $1 AND user_id = $2\`,
		\`UPDATE api_keys SET revoked_at = now()
		  WHERE tenant_id = $1 AND owner_id = $2 AND revoked_at IS NULL\`,
	} {
		if _, err := tx.ExecContext(ctx, q, tenantID, userID); err != nil {
			return fmt.Errorf("deactivate %s: %w", userID, err)
		}
	}
	return tx.Commit()
}`,
        caption: 'One `database/sql` transaction disables the user, deletes their sessions and revokes their keys together, always scoped by tenant. Running it twice leaves the same state.',
        lesson: 'l5-authn-middleware',
      },
    },
    {
      short: 'Passkeys',
      chapter: 'technique',
      title: 'Passkeys for everyone not on SSO',
      body: [
        'Smaller customers have no IdP, and some admin accounts should not depend on one. For them, offer **passkeys** (WebAuthn). The user\'s device creates a key pair for our site; we store only the **public key** and a credential id. To sign in, we send a random challenge, the device signs it after a fingerprint, face or PIN check, and we verify the signature.',
        'Two properties matter. There is no shared secret on our side, so a database leak reveals nothing that signs in. And the browser binds each credential to our domain (the relying party id), so a look-alike phishing site cannot get a valid signature. Use a maintained WebAuthn library for the verification.',
      ],
      callout: { kind: 'warn', text: 'Account recovery is the weak link. If "lost your passkey?" falls back to an email link, attackers will target the email. Encourage a second passkey and make recovery deliberate.' },
      changes: ['+ Passkeys for non-SSO users', '+ Store public keys only', '~ Phishing sites get nothing useful'],
      metrics: { after: '< 5 min', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          passkey: { kind: 'phone', x: -12, y: -7, label: 'small-team user', sub: 'passkey on phone', state: 'new', tags: [t('signs challenge', 'green', 'key')] },
          emp: emp(),
          app: app({ tags: [t('stores public key', 'green', 'lock')] }),
          db: db({ sub: 'public keys, no secrets' }),
          sessions: sessions(),
          idp: idp(),
          scim: scim(),
        },
        links: { ...sso(), pa: link('passkey', 'app', { via: sideRoute }), is: link('idp', 'scim'), sd: link('scim', 'db') },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['pa'], kind: 'ping', rate: 0.7, bounce: true }, { route: ['ei'], kind: 'mine', rate: 0.5, bounce: true }],
      },
    },
    {
      short: 'Plain keys',
      chapter: 'problem',
      title: 'API keys nobody can account for',
      body: [
        'Kestrel\'s payroll job calls our API nightly with an API key. Our `api_keys` table holds 1,200 such keys **in plain text**, none expire, every key can do everything its creator could, and we have no idea which ones are still used.',
        'Then an old database snapshot is exposed by mistake. Every key in it works immediately, with full permissions, until each customer is contacted and rotates by hand.',
      ],
      changes: ['+ 1,200 plain-text keys', '~ No scopes, no expiry, no last-used', '~ Snapshot leak = every key usable'],
      metrics: { after: '< 5 min', sso: 100, pw: 0, plain: 1200 },
      scene: {
        entities: {
          integ: integ({ tags: [t('key from 2022', 'amber', 'key')] }),
          emp: emp(),
          app: app(),
          db: db({ state: 'hot', sub: 'api_keys in plain text', tags: [t('full access keys', 'red', 'unlock')] }),
          sessions: sessions(),
          idp: idp(),
        },
        links: { ...sso(), ia: link('integ', 'app') },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['ia', 'ad'], kind: 'msg', rate: 0.8 }],
      },
    },
    {
      short: 'Key lifecycle',
      chapter: 'technique',
      title: 'API keys with a lifecycle',
      body: [
        'Treat each key as a managed credential. **Generate** 32 random bytes with a recognisable prefix such as `tsk_live_`, so secret scanners can spot leaks. **Show it once** and store only a SHA-256 hash; a fast hash is fine here because the key is long and random, unlike a password. **Scope** it (read projects, write tasks) and give it an **expiry**.',
        'Record **last used** (time and IP, written at most once a minute per key to spare the database), so customers can see and delete keys that nobody uses. **Rotate** with overlap: create the new key, deploy it, watch the old key\'s last-used time stop moving, then revoke the old one. Every create, use from a new IP, and revoke goes to the audit log.',
      ],
      predict: {
        question: 'We hash passwords with a slow, salted algorithm. Why is a single fast SHA-256 acceptable for API keys?',
        hint: 'Compare how many guesses it takes to find a 256-bit random value versus a human-chosen password.',
      },
      changes: ['+ Prefix + 256 random bits', '+ Stored as SHA-256 only', '+ Scopes, expiry, last-used', '+ Overlapping rotation', '~ Usable keys in db 1,200 → 0'],
      metrics: { after: '< 5 min', sso: 100, pw: 0, plain: 0 },
      scene: {
        entities: {
          integ: integ({ tags: [t('scope: payroll:read', 'blue', 'filter'), t('expires in 90 d', 'gray', 'timer')] }),
          emp: emp(),
          app: app({ tags: [t('hash, then look up', 'green', 'hash')] }),
          db: db({ sub: 'key hashes + last used', tags: [t('nothing usable', 'green', 'lock')] }),
          sessions: sessions(),
          idp: idp(),
        },
        links: { ...sso(), ia: link('integ', 'app') },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['ia', 'ad'], kind: 'msg', rate: 0.8, back: true }],
      },
      go: {
        code: `const keyPrefix = "tsk_live_" // recognisable: secret scanners can match it

// newAPIKey returns the key to show the user once, and the hash to store.
func newAPIKey() (shown string, stored [32]byte, err error) {
	b := make([]byte, 32) // 256 random bits: no need for a slow password hash
	if _, err := rand.Read(b); err != nil {
		return "", stored, err
	}
	shown = keyPrefix + base64.RawURLEncoding.EncodeToString(b)
	return shown, sha256.Sum256([]byte(shown)), nil
}

// On each request: hash the presented key and look the hash up.
// The database never holds a usable key, so a leaked table is not a breach of keys.
func keyHash(presented string) [32]byte {
	return sha256.Sum256([]byte(presented))
}`,
        caption: '`crypto/rand` for the secret, `crypto/sha256` for storage, `encoding/base64.RawURLEncoding` so the key is safe in headers and URLs. Index the hash column for the lookup.',
        lesson: 'l7-secrets',
      },
    },
    {
      short: 'Service accounts',
      chapter: 'technique',
      title: 'Integrations should not belong to a person',
      body: [
        'Kestrel\'s payroll key was created by Priya. When Priya leaves and SCIM revokes her keys, payroll breaks at 2 a.m. The integration was never hers; it was Kestrel\'s.',
        'A **service account** is a non-human identity owned by the tenant (or a team), with its own minimal scopes and its own audit trail. Admins manage its keys, and its access survives staff changes. Better still, let machines get **short-lived tokens** instead of long-lived keys: the OAuth client credentials flow, or workload identity federation where the customer\'s cloud vouches for their job, so there is no long-lived secret to leak.',
      ],
      callout: { kind: 'tip', text: 'Show service accounts in the admin UI next to people, with owner, scopes, key ages and last-used. Unowned, unused service accounts are a classic way in.' },
      changes: ['+ Service account: payroll-sync', '+ Owned by the tenant, minimal scopes', '~ Prefer short-lived tokens'],
      metrics: { after: '< 5 min', sso: 100, pw: 0, plain: 0 },
      scene: {
        entities: {
          integ: integ({ label: 'svc: payroll-sync', sub: 'owned by Kestrel', tags: [t('service account', 'violet', 'bot'), t('token: 1 h', 'green', 'timer')] }),
          emp: emp(),
          app: app(),
          db: db({ sub: 'key hashes + last used' }),
          sessions: sessions(),
          idp: idp(),
          scim: scim(),
        },
        links: { ...sso(), ia: link('integ', 'app'), is: link('idp', 'scim'), sd: link('scim', 'db') },
        flows: [{ route: ['ea', 'ad'], rate: 1, back: true }, { route: ['ia', 'ad'], kind: 'msg', rate: 0.8, back: true }],
      },
    },
    {
      short: 'Departure',
      chapter: 'case',
      title: 'Case: Priya\'s last day',
      body: [
        'At 17:02 Kestrel\'s IT disables Priya in their IdP. At 17:03 the IdP sends a SCIM `PATCH` with `active: false`. Our handler deactivates her in one transaction: her two browser sessions are deleted, her personal API key is revoked, her projects pass to her manager, and four audit events record each change with the actor "Kestrel IdP via SCIM".',
        'At 17:05 she tries to open the app from home and is sent to the IdP, which refuses her. At 02:00 the payroll sync runs as its service account and succeeds. Watch the pieces that make this work: SCIM request errors per tenant, time from IdP change to our change, and SSO sign-in failures by reason, such as a clock skew or an expired IdP certificate.',
      ],
      callout: { kind: 'tip', text: 'IdP signing certificates expire. Store their expiry dates per tenant and warn the customer\'s admins weeks ahead; otherwise their whole company is locked out on the day.' },
      changes: ['~ IdP disables Priya 17:02', '+ SCIM deactivate 17:03', '− Sessions and personal key revoked', '~ Service account keeps payroll running'],
      metrics: { after: '1 min', sso: 100, pw: 0, plain: 0 },
      scene: {
        entities: {
          leaver: leaver({ label: 'Priya, last day', sub: 'disabled 17:02', state: 'off', tags: [t('refused', 'gray', 'ban')] }),
          integ: integ({ label: 'svc: payroll-sync', sub: 'owned by Kestrel', tags: [t('still works', 'green', 'check')] }),
          emp: emp(),
          app: app(),
          db: db({ sub: 'Priya inactive' }),
          sessions: sessions({ tags: [t('2 sessions deleted', 'green', 'check')] }),
          idp: idp({ tags: [t('Priya disabled', 'gray', 'ban')] }),
          scim: scim({ tags: [t('PATCH 17:03', 'blue', 'clock')] }),
          audit: audit({ state: 'new', tags: [t('4 events', 'blue', 'list')] }),
        },
        links: {
          ...sso(),
          is: link('idp', 'scim', { label: 'PATCH active=false' }),
          sd: link('scim', 'db'),
          sa: link('scim', 'audit'),
          la: link('leaver', 'app', { fail: 1, via: sideRoute }),
          ia: link('integ', 'app'),
        },
        flows: [
          { route: ['is', 'sd'], kind: 'write', rate: 0.8 },
          { route: ['sa'], kind: 'write', rate: 0.6 },
          { route: ['la'], kind: 'fail', rate: 0.5 },
          { route: ['ia', 'ad'], kind: 'msg', rate: 0.7, back: true },
          { route: ['ea', 'ad'], rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Enterprise customers want identity to stay with them. Offer SSO per tenant over SAML and OIDC, routed by verified domains, verified carefully with maintained libraries, and keyed on issuer plus subject. Add SCIM so joiners, movers and leavers reach you in minutes, and make deactivation revoke sessions and keys. Offer passkeys to everyone else. Give API keys a lifecycle: prefixed, random, hashed at rest, scoped, expiring, rotated with overlap and visible by last use. Put integrations on tenant-owned service accounts, ideally with short-lived tokens.',
        'Every provisioning change, key creation and sign-in in this story should leave a record that survives. That is the story **Audit Logging**.',
      ],
      metrics: { after: '1 min', sso: 100, pw: 0, plain: 0 },
      scene: {
        entities: {
          passkey: { kind: 'phone', x: -12, y: -7, label: 'small-team user', sub: 'passkey on phone' },
          integ: integ({ label: 'svc: payroll-sync', sub: 'owned by Kestrel' }),
          emp: emp({ tags: [t('SSO', 'green', 'shield')] }),
          app: app(),
          db: db({ sub: 'key hashes, no passwords' }),
          sessions: sessions(),
          idp: idp(),
          scim: scim(),
          audit: audit(),
        },
        links: { ...sso(), pa: link('passkey', 'app', { via: sideRoute }), is: link('idp', 'scim'), sd: link('scim', 'db'), sa: link('scim', 'audit'), ia: link('integ', 'app') },
        flows: [...ssoFlows(0.5), { route: ['is', 'sd'], kind: 'write', rate: 0.4 }, { route: ['ia', 'ad'], kind: 'msg', rate: 0.6, back: true }, { route: ['pa'], kind: 'ping', rate: 0.4, bounce: true }],
      },
    },
  ],
  lessons: ['b7-sec-oauth-oidc', 'l5-authn-basics', 'l5-authn-middleware', 'b7-sec-sessions-jwt', 'l7-secrets', 'b7-sec-authz-models'],
  goTakeaway:
    'In Go, model each tenant\'s SSO connection as data and verify sign-ins with maintained libraries: `golang.org/x/oauth2` for the code exchange (with PKCE) and `github.com/coreos/go-oidc/v3/oidc` for ID tokens, cached per tenant; use a well-known SAML library rather than `encoding/xml`. Write SCIM handlers as idempotent `database/sql` transactions that revoke sessions and keys together. For API keys, use `crypto/rand` for 32 random bytes, a recognisable prefix, and store only `sha256.Sum256` of the key, with scopes, expiry and a throttled last-used update.',
  modelNote: 'A conceptual model: seat counts, timings and key counts are illustrative, the IdP products named are examples, and real SAML, OIDC and SCIM exchanges have more steps and fields than drawn.',
  thinking: {
    model:
      'In B2B, the customer owns their people; you own the access you grant them. Every credential you issue (session, API key, role) must be traceable to an identity the customer controls, and must die when that identity changes.',
    questions: [
      'Who is the source of truth for this person: our database or the customer\'s IdP?',
      'What credentials do we issue after sign-in, and how long do they live?',
      'When the customer disables someone, how long until every one of those credentials stops working?',
      'Is this credential owned by a person or by the organisation, and what happens when the person leaves?',
      'If our database leaked today, which stored values would let someone sign in?',
    ],
    approach: [
      'Make the customer\'s IdP the source of truth: SSO for sign-in, SCIM for lifecycle.',
      'List every credential you issue and give each an owner, scope, lifetime and revocation path.',
      'Store only verifiers: password hashes, passkey public keys, API key hashes, never usable secrets.',
      'Move integrations to service accounts and short-lived tokens, owned by the tenant.',
      'Monitor the identity plumbing: SCIM errors and delay, SSO failures by reason, IdP certificate expiry.',
    ],
    rulesOfThumb: [
      'Key users on issuer plus subject, never on email alone.',
      'Only route an email domain to an IdP after the tenant proves they own the domain.',
      'If deprovisioning cannot reach a credential, that credential\'s lifetime is your offboarding time.',
      'Fast hashes are fine for long random secrets; human-chosen passwords need slow, salted hashing.',
    ],
    misconceptions: [
      { myth: 'With SSO, disabling a user in the IdP removes their access everywhere.', reality: 'It only blocks new sign-ins. Existing sessions and API tokens in each app live on until the app is told (SCIM) or they expire.' },
      { myth: 'API keys are just passwords for machines, so store them like passwords.', reality: 'They should be long random values you generate, shown once, stored as a fast hash, scoped, expiring and rotatable. That is stronger and simpler than password storage.' },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'blast-radius'],
  },
}
