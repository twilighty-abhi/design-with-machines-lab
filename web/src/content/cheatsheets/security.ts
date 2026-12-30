import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'security',
  title: 'Security',
  blurb: 'Who you are, what you may do, and keeping data and secrets safe. Assume every layer can fail, so put a check at each one.',
  sections: [
    {
      title: 'Authentication',
      story: 'authentication',
      cards: [
        {
          title: 'Storing passwords',
          blocks: [
            {
              kind: 'table',
              head: ['Choice', 'Verdict', 'Why'],
              rows: [
                ['Plain text or reversible encryption', 'Never', 'One leak exposes every password, and people reuse them'],
                ['Fast hash (SHA-256, MD5)', 'Never', 'A GPU tries billions of guesses a second'],
                ['**argon2id**', 'First choice', 'Slow and memory-hard, so GPUs gain little'],
                ['**bcrypt** (cost 10–12+)', 'Fine', 'Slow and battle-tested; reads at most 72 bytes of input'],
                ['scrypt or PBKDF2', 'Acceptable', 'Use when policy (for example FIPS) requires them'],
              ],
            },
            {
              kind: 'code',
              code: `// bcrypt lives in golang.org/x/crypto/bcrypt; it salts for you.
func hashPassword(pw string) ([]byte, error) {
\treturn bcrypt.GenerateFromPassword([]byte(pw), 12)
}

func checkPassword(hash []byte, pw string) bool {
\treturn bcrypt.CompareHashAndPassword(hash, []byte(pw)) == nil
}`,
              caption: 'The hash string stores the salt and the cost, so you can raise the cost later and rehash on the next successful login.',
            },
          ],
          see: [{ story: 'authentication', step: 0 }, { story: 'authentication', step: 1 }],
          lessons: ['l5-password-hashing', 'l7-security-crypto'],
        },
        {
          title: 'Blunting guessing',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Credential stuffing** replays email and password pairs leaked from other sites. The passwords are right; the person is not.',
                'Limit attempts **per account and per IP**, with a growing delay. Count failures in a shared store, not in one instance.',
                'Avoid hard lockouts: an attacker can lock your real users out on purpose. Prefer delays, a challenge, or a second factor.',
                'Reject passwords that appear in known breach lists, and allow long passphrases.',
                'Return the same message and similar timing for "no such user" and "wrong password".',
              ],
            },
            { kind: 'tip', text: 'First question: what does an attacker already have? A leaked list of real passwords defeats any hashing; only limits and a second factor help.' },
          ],
          see: [{ story: 'authentication', step: 2 }, { story: 'authentication', step: 3 }],
          lessons: ['l5-authn-basics', 'l5-rate-limiting'],
        },
        {
          title: 'A second factor',
          blocks: [
            {
              kind: 'table',
              head: ['Factor', 'Stops stuffing', 'Stops phishing', 'Watch out'],
              rows: [
                ['SMS code', 'Yes', 'No', 'SIM swaps; codes can be relayed'],
                ['Authenticator app (TOTP)', 'Yes', 'No', 'A fake page can ask for the code too'],
                ['Push approval', 'Yes', 'Partly', 'Prompt fatigue: show a number to match'],
                ['**Passkey / security key (WebAuthn)**', 'Yes', 'Yes', 'Bound to the real domain, so a look-alike site gets nothing'],
              ],
            },
            { kind: 'warn', text: 'Recovery codes and "lost my phone" flows are part of the factor. A weak recovery path cancels a strong second factor.' },
          ],
          see: [{ story: 'authentication', step: 4 }, { story: 'authentication', step: 5 }],
          lessons: ['l5-authn-basics', 'b7-sec-oauth-oidc'],
        },
        {
          title: 'Session or token',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Server-side session', 'Signed token (JWT)'],
              rows: [
                ['What the client holds', 'A random id', 'Claims plus a signature'],
                ['Check per request', 'Look up the id in a store', 'Verify the signature, no lookup'],
                ['Log out / revoke', 'Delete the row: instant', 'Hard: valid until expiry, or keep a deny list'],
                ['Good for', 'Browser apps behind your own domain', 'Service-to-service, short-lived access tokens'],
              ],
            },
            {
              kind: 'code',
              code: `http.SetCookie(w, &http.Cookie{
\tName:     "__Host-sid",
\tValue:    sessionID,
\tPath:     "/",
\tHttpOnly: true,
\tSecure:   true,
\tSameSite: http.SameSiteLaxMode,
\tMaxAge:   8 * 60 * 60,
})`,
              caption: 'The id is 32 random bytes from `crypto/rand`. HttpOnly keeps scripts away from it; Secure and the `__Host-` prefix keep it on HTTPS and this host.',
            },
            { kind: 'tip', text: 'Using JWTs: keep access tokens short (minutes), pin the algorithm when verifying, check `exp`, `iss` and `aud`, and revoke by rotating refresh tokens.' },
          ],
          see: [{ story: 'authentication', step: 6 }, { story: 'authentication', step: 7 }],
          lessons: ['l5-sessions', 'l5-jwt', 'b7-sec-sessions-jwt'],
        },
        {
          title: 'Side doors and SSO',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Password reset:** a random single-use token, stored hashed, valid for minutes. Same reply whether or not the email exists.',
                'After a reset or a password change, end every other session and tell the user by email.',
                'Treat email change, MFA removal and API key creation like a login: ask again (step-up).',
              ],
            },
            {
              kind: 'steps',
              items: [
                'Your app redirects to the identity provider with a `state` value and a PKCE challenge.',
                'The user signs in there (password, passkey, company SSO).',
                'The provider redirects back with a one-time **code**.',
                'Your server swaps the code (plus the PKCE verifier) for tokens over a back channel.',
                'Verify the ID token (signature, `iss`, `aud`, `exp`, nonce), then start your own session.',
              ],
            },
          ],
          see: [{ story: 'authentication', step: 8 }, { story: 'authentication', step: 9 }],
          lessons: ['b7-sec-oauth-oidc', 'l5-authn-basics'],
        },
      ],
    },
    {
      title: 'Authorization',
      story: 'authorization',
      cards: [
        {
          title: 'Check every request',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Logged in is not allowed.** Authentication says who; authorization decides what, for this object, right now.',
                'Deny by default. A new route with no rule should fail closed.',
                'Scope the query by the caller, so a missing check returns nothing instead of someone else\'s row.',
                'Answer 404 for objects the caller may not see, so ids cannot be probed.',
              ],
            },
            {
              kind: 'code',
              code: `func (s *Store) Invoice(ctx context.Context, userID, id int64) (Invoice, error) {
\tvar inv Invoice
\terr := s.db.QueryRowContext(ctx,
\t\t"SELECT id, total FROM invoices WHERE id = $1 AND owner_id = $2",
\t\tid, userID).Scan(&inv.ID, &inv.Total)
\tif errors.Is(err, sql.ErrNoRows) {
\t\treturn Invoice{}, ErrNotFound
\t}
\treturn inv, err
}`,
              caption: 'The owner is part of the lookup, not a check someone has to remember afterwards.',
            },
          ],
          see: [{ story: 'authorization', step: 0 }, { story: 'authorization', step: 1 }],
          lessons: ['l5-authz', 'b7-sec-owasp-api'],
        },
        {
          title: 'Where checks live',
          blocks: [
            {
              kind: 'table',
              head: ['Layer', 'Checks', 'Example'],
              rows: [
                ['Gateway / middleware', 'Is there a valid identity? Coarse role for the route', '`/admin/*` needs staff'],
                ['Handler or service', 'Ownership and business rules for this object', 'Only the author edits a draft'],
                ['Database', 'Last line: scoped queries, row-level security, a least-privilege DB user', '`WHERE tenant_id = $1`'],
              ],
            },
            { kind: 'tip', text: 'Put the object check next to the data lookup. Middleware cannot know who owns invoice 42 without loading it.' },
          ],
          see: [{ story: 'authorization', step: 2 }],
          lessons: ['l5-authn-middleware', 'l3-middleware-pattern'],
        },
        {
          title: 'Common API holes',
          blocks: [
            {
              kind: 'table',
              head: ['Hole', 'Looks like', 'Defence'],
              rows: [
                ['Object-level (BOLA / IDOR)', 'Change `/orders/41` to `/orders/42`', 'Scope every lookup by caller'],
                ['Function-level', 'A normal user calls an admin endpoint', 'Role check per route, deny by default'],
                ['Property-level (mass assignment)', 'Body sends `"role":"admin"`', 'Decode into narrow input structs'],
                ['Too much data out', 'Response includes hashes or internal fields', 'Separate response types'],
                ['Unlimited resources', 'Huge pages, giant uploads, endless retries', 'Limits, quotas, timeouts'],
                ['SSRF', 'Server fetches a URL the user chose', 'Allow-list hosts, block internal ranges'],
              ],
            },
            {
              kind: 'code',
              code: `type profileUpdate struct {
\tName  string \`json:"name"\`
\tEmail string \`json:"email"\`
}

var in profileUpdate
dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
dec.DisallowUnknownFields()
if err := dec.Decode(&in); err != nil {
\thttp.Error(w, "bad request", http.StatusBadRequest)
\treturn
}`,
              caption: 'No `Role` field exists to fill, and the body is capped at 1 MiB.',
            },
          ],
          see: [{ story: 'authorization', step: 3 }],
          lessons: ['b7-sec-owasp-api', 'l5-request-json', 'l5-validation'],
        },
        {
          title: 'RBAC, ABAC, ReBAC',
          blocks: [
            {
              kind: 'table',
              head: ['Model', 'Rule reads like', 'Fits', 'Strains when'],
              rows: [
                ['Roles (RBAC)', 'Editors may publish', 'Staff tools, a few kinds of people', 'Roles multiply per team and per region'],
                ['Attributes (ABAC)', 'Same department and office hours', 'Policies over many fields', 'Rules get hard to test and explain'],
                ['Relationships (ReBAC)', 'Viewer of the folder that holds the doc', 'Sharing, teams, nested folders', 'Needs a graph store and care with caching'],
              ],
            },
            { kind: 'tip', text: 'Start with roles plus ownership. Most apps need nothing more until users start sharing things with each other.' },
          ],
          see: [{ story: 'authorization', step: 4 }, { story: 'authorization', step: 5 }],
          lessons: ['b7-sec-authz-models', 'l5-authz'],
        },
        {
          title: 'Least privilege',
          blocks: [
            {
              kind: 'list',
              items: [
                'Give each service and job its own identity and only the grants it needs. A thumbnail worker does not need the users table.',
                'Separate DB users for read-only, app and migrations. Prefer short-lived credentials.',
                '**Confused deputy:** when a service acts for a user, pass the user\'s identity and check *their* rights, not the service\'s.',
                'Dangerous actions get a second lock: re-authentication, a second approver, or both.',
                'Write an audit record: who, on whose behalf, what, which object, when, from where. Append-only.',
              ],
            },
          ],
          see: [{ story: 'authorization', step: 6 }, { story: 'authorization', step: 8 }, { story: 'authorization', step: 9 }],
          lessons: ['b7-sec-authz-models', 'b7-sec-threat-modeling'],
        },
      ],
    },
    {
      title: 'Encryption & Secrets',
      story: 'encryption-secrets',
      cards: [
        {
          title: 'TLS on every hop',
          blocks: [
            {
              kind: 'list',
              items: [
                'TLS gives three things: **privacy** (nobody reads), **integrity** (nobody edits), **identity** (it really is the server).',
                'Allow TLS 1.2 and 1.3 only; TLS 1.3 needs one round trip to set up and drops old ciphers.',
                'Send HSTS so browsers never try plain HTTP. Automate certificate renewal and alert well before expiry.',
                'A load balancer that ends TLS leaves the next hop in clear text unless you encrypt it again.',
              ],
            },
            { kind: 'tip', text: 'First question: on which hops can someone read this request? Draw them. Every unencrypted line is a place to fix.' },
          ],
          see: [{ story: 'encryption-secrets', step: 0 }, { story: 'encryption-secrets', step: 1 }],
          lessons: ['b1-web-tls', 'b7-sec-tls-mtls'],
        },
        {
          title: 'Trust no network',
          blocks: [
            {
              kind: 'code',
              code: `srv := &http.Server{
\tAddr: ":9443",
\tTLSConfig: &tls.Config{
\t\tMinVersion: tls.VersionTLS13,
\t\tClientCAs:  internalCAs,
\t\tClientAuth: tls.RequireAndVerifyClientCert,
\t},
}
log.Fatal(srv.ListenAndServeTLS("server.crt", "server.key"))`,
              caption: 'Mutual TLS: the server also checks a certificate from the caller, so each service proves who it is.',
            },
            {
              kind: 'list',
              items: [
                'Issue short-lived service certificates (hours to days) and rotate them automatically.',
                'mTLS proves *which service* is calling; still authorize what that service may do.',
                'A service mesh can add mTLS without code changes, at the cost of a proxy per pod.',
              ],
            },
          ],
          see: [{ story: 'encryption-secrets', step: 2 }],
          lessons: ['b7-sec-tls-mtls', 'l7-security-web'],
        },
        {
          title: 'Envelope encryption',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Make a fresh random **data key** (DEK) for a record or file.',
                'Encrypt the data with it locally (AES-256-GCM).',
                'Ask the KMS to wrap the DEK with a **key-encryption key** (KEK) that never leaves the KMS.',
                'Store the wrapped DEK next to the ciphertext; drop the plaintext DEK from memory.',
                'To rotate the KEK, rewrap the small DEKs. The bulk data stays as it is.',
              ],
            },
            {
              kind: 'code',
              code: `func open(dek, sealed []byte) ([]byte, error) {
\tblock, err := aes.NewCipher(dek)
\tif err != nil {
\t\treturn nil, err
\t}
\tgcm, err := cipher.NewGCM(block)
\tif err != nil {
\t\treturn nil, err
\t}
\tif len(sealed) < gcm.NonceSize() {
\t\treturn nil, errors.New("ciphertext too short")
\t}
\tnonce, ct := sealed[:gcm.NonceSize()], sealed[gcm.NonceSize():]
\treturn gcm.Open(nil, nonce, ct, nil)
}`,
              caption: 'GCM fails loudly if anyone changed a byte. Never reuse a nonce with the same key.',
            },
          ],
          see: [{ story: 'encryption-secrets', step: 4 }, { story: 'encryption-secrets', step: 5 }, { story: 'encryption-secrets', step: 6 }],
          lessons: ['l7-security-crypto', 'b7-sec-secrets'],
        },
        {
          title: 'Where secrets live',
          blocks: [
            {
              kind: 'table',
              head: ['Place', 'Verdict', 'Why'],
              rows: [
                ['In code or git', 'Never', 'History keeps it forever; every clone has it'],
                ['Env var from the deploy config', 'Acceptable', 'Easy, but leaks into crash dumps, child processes and `ps` views'],
                ['Mounted file from a secrets manager', 'Good', 'Access is logged, rotation without a rebuild'],
                ['Dynamic, short-lived credentials', 'Best', 'Each instance gets its own; a leak expires by itself'],
              ],
            },
            {
              kind: 'steps',
              items: [
                'Leaked a key? **Revoke and rotate first**, before anything else.',
                'Check the provider\'s logs for use since the leak.',
                'Then remove it from history, and add a secret scanner to CI and pre-commit.',
              ],
            },
          ],
          see: [{ story: 'encryption-secrets', step: 7 }, { story: 'encryption-secrets', step: 8 }],
          lessons: ['b7-sec-secrets', 'l7-secrets', 'b6-k8s-config-probes'],
        },
        {
          title: 'Threat model: STRIDE',
          blocks: [
            {
              kind: 'table',
              head: ['Threat', 'Ask', 'Usual defence'],
              rows: [
                ['**S**poofing', 'Can someone pretend to be a user or service?', 'Strong auth, MFA, mTLS'],
                ['**T**ampering', 'Can data change in transit or at rest?', 'TLS, signatures, GCM'],
                ['**R**epudiation', 'Can someone deny doing it?', 'Audit logs nobody can edit'],
                ['**I**nformation disclosure', 'Can data leak?', 'Encryption, authz, hold less'],
                ['**D**enial of service', 'Can someone exhaust it?', 'Rate limits, quotas, timeouts'],
                ['**E**levation of privilege', 'Can someone gain rights?', 'Deny by default, least privilege'],
              ],
            },
            { kind: 'tip', text: 'The cheapest defence is data you never stored: drop fields you do not need, tokenize card numbers, delete on a schedule.' },
          ],
          see: [{ story: 'encryption-secrets', step: 9 }, { story: 'authorization', step: 7 }],
          lessons: ['b7-sec-threat-modeling', 'b7-sec-owasp-api'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Security numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '100–300 ms', label: 'Target time for one password hash on your servers (tune the cost to hit it)' },
                { value: 'bcrypt 10–12+', label: 'Common bcrypt cost; each +1 doubles the work' },
                { value: '19 MiB, t=2, p=1', label: 'OWASP minimum argon2id settings (memory, passes, threads)' },
                { value: '72 bytes', label: 'Most input bcrypt reads; longer passwords need another plan' },
                { value: '≥ 128 bits', label: 'Randomness in a session id or reset token (16+ bytes from crypto/rand)' },
                { value: '5–15 min', label: 'Typical access-token lifetime (illustrative); refresh tokens last longer and rotate' },
                { value: '15–60 min', label: 'Typical password-reset link lifetime, single use (illustrative)' },
                { value: '30 s, 6 digits', label: 'Standard TOTP step and code length' },
                { value: '1 RTT', label: 'TLS 1.3 full handshake (TLS 1.2 needs 2)' },
                { value: '90 days', label: 'Let\'s Encrypt certificate lifetime; the public maximum keeps shrinking, so automate renewal' },
                { value: '32 / 12 bytes', label: 'AES-256 key size / GCM nonce size' },
              ],
            },
          ],
          see: [{ story: 'authentication', step: 1 }, { story: 'encryption-secrets', step: 5 }],
          lessons: ['l5-password-hashing', 'l7-security-crypto'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom, cause, action',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Login spikes from many IPs, high failure rate, a few successes', likely: 'Credential stuffing with a leaked list', act: 'Per-account and per-IP limits, breached-password checks, push MFA' },
                { see: 'Users report codes entered but accounts taken anyway', likely: 'Phishing page relaying OTP codes', act: 'Offer passkeys; alert on new device logins' },
                { see: 'A logged-out or fired user still calls the API', likely: 'Long-lived JWTs with no revocation', act: 'Shorten access tokens, rotate refresh tokens, keep a deny list' },
                { see: 'Sequential ids in logs from one account fetching many objects', likely: 'BOLA: object ids not scoped to the caller', act: 'Scope queries by owner; return 404; add a test per endpoint' },
                { see: 'A normal user suddenly has admin rights', likely: 'Mass assignment from the request body', act: 'Narrow input structs; audit role changes' },
                { see: 'One worker\'s credential could read every table', likely: 'Shared, over-broad service account', act: 'One identity per service, least-privilege grants' },
                { see: 'Secret scanner flags a key in a commit', likely: 'Key pasted into code or config', act: 'Revoke and rotate now, check usage logs, then clean history' },
                { see: 'Outage when a certificate expired', likely: 'Manual renewal, no expiry alert', act: 'Automate renewal; alert 30 and 7 days out' },
                { see: 'Internal traffic readable in a packet capture', likely: 'TLS ends at the load balancer', act: 'Re-encrypt to the backend or adopt mTLS' },
                { see: 'A backup copy turns up outside the company', likely: 'Unencrypted snapshots, keys stored with data', act: 'Encrypt at rest with keys in a KMS; restrict snapshot access' },
              ],
            },
          ],
          see: [{ story: 'authentication', step: 2 }, { story: 'authorization', step: 3 }, { story: 'encryption-secrets', step: 7 }],
          lessons: ['b7-sec-owasp-api', 'b7-sec-threat-modeling'],
        },
      ],
    },
  ],
}
