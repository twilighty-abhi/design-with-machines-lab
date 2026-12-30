import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'security',
  title: 'Security',
  blurb: 'Who you are, what you may do, keeping data and secrets safe, forgetting people properly, surviving floods and bots, and leaving a record nobody can rewrite. Assume every layer can fail, so put a check at each one.',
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
          see: [{ story: 'authentication', step: 9 }, { story: 'authentication', step: 10 }],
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
          see: [{ story: 'authorization', step: 7 }, { story: 'authorization', step: 8 }, { story: 'authorization', step: 9 }, { story: 'authorization', step: 10 }],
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
          see: [{ story: 'encryption-secrets', step: 0 }, { story: 'encryption-secrets', step: 1 }, { story: 'encryption-secrets', step: 2 }],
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
          see: [{ story: 'encryption-secrets', step: 3 }],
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
          see: [{ story: 'encryption-secrets', step: 4 }, { story: 'encryption-secrets', step: 5 }, { story: 'encryption-secrets', step: 6 }, { story: 'encryption-secrets', step: 7 }],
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
          see: [{ story: 'encryption-secrets', step: 8 }, { story: 'encryption-secrets', step: 9 }],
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
          see: [{ story: 'encryption-secrets', step: 10 }, { story: 'authorization', step: 7 }],
          lessons: ['b7-sec-threat-modeling', 'b7-sec-owasp-api'],
        },
      ],
    },
    {
      title: 'Privacy Engineering & Data Deletion',
      story: 'privacy-engineering',
      cards: [
        {
          title: 'Every copy, and how it forgets',
          blocks: [
            {
              kind: 'table',
              head: ['Copy', 'How it forgets the person'],
              rows: [
                ['Primary + replicas', 'Delete (replicas follow); hide the account at once, finish in the background'],
                ['Cache', 'Delete the key; TTLs as the backstop'],
                ['Search index', 'Delete event through the same CDC feed that filled it'],
                ['Topic / event log', 'Short time retention, or a tombstone on a compacted topic (counts only after compaction runs)'],
                ['Event store kept forever', 'Never put personal data in it: ids only, or fields encrypted per user'],
                ['Warehouse', 'Aggregates plus pseudonymous ids, not raw events'],
                ['Logs', 'No personal data at all; short retention'],
                ['Backups', 'Short fixed expiry, plus a **deletion ledger** of erased ids re-applied on every restore'],
                ['Vendors (email, CRM)', 'Their deletion API, as one more step in the workflow'],
              ],
            },
            { kind: 'tip', text: 'Your real worst-case deletion time is the **longest retention of any store holding personal data**. Write it down; fix the stores with no limit first.' },
            { kind: 'list', items: ['**Classify** every column, event field and log attribute: public, internal, personal, sensitive. CI fails on a new field with no class.', 'Keep the **data map** (store, classes, owner, retention, how to erase) next to the schema, not in a wiki.'] },
          ],
          see: [{ story: 'privacy-engineering', step: 1 }, { story: 'privacy-engineering', step: 2 }, { story: 'privacy-engineering', step: 3 }, { story: 'privacy-engineering', step: 5 }, { story: 'privacy-engineering', step: 6 }],
          lessons: ['b7-ops-disaster-recovery', 'b5-async-kafka-rabbitmq', 'b4-dtx-outbox-cdc'],
        },
        {
          title: 'Deletion is a workflow',
          blocks: [
            { kind: 'steps', items: ['Record a **deletion request** (who, when, deadline); disable sign-in and hide the profile now.', 'Erase from directly reachable stores; publish `user.erased` for every other owning team.', 'Each store reports back; the request closes only when every store on the data map has.', 'Retry until done: every step **idempotent**. Alert on open requests and the **age of the oldest**, well before the legal deadline.', 'Prove it daily: a synthetic **canary user** with a unique marker, erased, then a sweep of every store for the marker.'] },
            {
              kind: 'code',
              code: `type Eraser interface {
	Erase(ctx context.Context, userID int64) error // must be idempotent
}

func eraseAll(ctx context.Context, userID int64, stores map[string]Eraser) error {
	var errs []error
	for name, s := range stores {
		if err := s.Erase(ctx, userID); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", name, err))
		}
	}
	return errors.Join(errs...) // nil only when every store is done
}`,
              caption: 'One small interface per store. `errors.Join` reports every failing store, so the next retry knows what is left.',
            },
            { kind: 'warn', text: 'Alert on the canary sweep, not only on the workflow. The workflow cannot report on a store it does not know about (a logging middleware, a newsletter vendor).' },
          ],
          see: [{ story: 'privacy-engineering', step: 4 }, { story: 'privacy-engineering', step: 9 }],
          lessons: ['b4-dtx-outbox-cdc', 'l7-logging-production'],
        },
        {
          title: 'Shred, pseudonymise, keep on purpose',
          blocks: [
            {
              kind: 'table',
              head: ['Technique', 'What it buys', 'Limit'],
              rows: [
                ['**Crypto-shredding**: per-user data key, wrapped by a KMS', 'Delete one key; every encrypted copy in every backup becomes unreadable', 'The key store needs short backup retention; plaintext copies made later are not covered'],
                ['**Pseudonymisation**: HMAC of the id with a pipeline-only key', 'Joins still work; a warehouse leak names nobody directly', 'Still personal data in law: the key re-links it'],
                ['**Anonymous aggregates**', 'No one can be singled out', 'Suppress small groups'],
                ['**Kept on purpose** (tax, fraud, legal hold)', 'Meets the obligation', 'Only the needed fields, own retention date, tell the user'],
              ],
            },
            { kind: 'code', code: `func pseudonym(key []byte, userID string) string {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(userID))
	return hex.EncodeToString(m.Sum(nil))
}`, caption: 'A plain hash of the id is not a pseudonym: anyone can hash every id and match. Rotating the key orphans old pseudonyms.' },
            { kind: 'tip', text: 'Types that hold personal data can implement `slog.LogValuer`, so `slog.Info("saved", "user", u)` logs an id, never an email.' },
          ],
          see: [{ story: 'privacy-engineering', step: 2 }, { story: 'privacy-engineering', step: 7 }, { story: 'privacy-engineering', step: 8 }, { story: 'privacy-engineering', step: 10 }],
          lessons: ['l7-security-crypto', 'b7-sec-threat-modeling', 'l3-slog-advanced'],
        },
      ],
    },
    {
      title: 'DDoS, Bots & Abuse',
      story: 'abuse-defence',
      cards: [
        {
          title: 'Match the defence to the layer',
          blocks: [
            {
              kind: 'table',
              head: ['Attack', 'Exhausts', 'Stopped by'],
              rows: [
                ['Volumetric (reflection, amplification)', 'Your uplink bandwidth', 'An anycast edge with far more capacity: bought, not built'],
                ['Protocol (SYN flood)', 'Connection tables in LBs and firewalls', 'Edge terminates TCP/TLS: SYN cookies, connection limits'],
                ['Layer 7 (valid HTTP, uncacheable)', 'App CPU, database, your cloud bill', 'Edge caching, request bounds, shedding, WAF and rate rules'],
                ['Credential stuffing', 'Accounts, not capacity', 'Limits per account, device and network prefix; breached-password checks; passkeys or MFA'],
                ['Scraping', 'Your data and margins', 'Accounts for bulk views, page caps, partner API keys with quotas'],
              ],
            },
            { kind: 'warn', text: 'More pods do nothing against a full pipe, and a per-IP limit does nothing against 50,000 home IPs sending one request each. Pick the layer first.' },
          ],
          see: [{ story: 'abuse-defence', step: 1 }, { story: 'abuse-defence', step: 2 }, { story: 'abuse-defence', step: 4 }, { story: 'abuse-defence', step: 7 }, { story: 'abuse-defence', step: 8 }],
          lessons: ['b5-cache-cdn-http', 'b7-sec-owasp-api'],
        },
        {
          title: 'Make layer 7 cheap for you, costly for them',
          blocks: [
            { kind: 'list', items: ['**Lock the back door**: the origin accepts only the edge\'s published ranges plus proof (mTLS, or a secret header compared in constant time). Move to an IP never in public DNS.', '**Cache at the edge**: normalise query strings, drop unknown parameters, cache popular results briefly.', '**Bound every request**: set `http.Server` timeouts (the zero value has none), header and body caps, page size caps.', '**Shed early**: fixed slots for expensive endpoints; a fast `503` + `Retry-After` when full.', '**Cap autoscaling**: absorbing an attack by scaling out turns denial of service into denial of wallet.', 'Put expensive operations behind sign-in; anonymous requests trigger only cheap work.'] },
            {
              kind: 'code',
              code: `searchSlots := make(chan struct{}, 64)

mux.HandleFunc("GET /search", func(w http.ResponseWriter, r *http.Request) {
	select {
	case searchSlots <- struct{}{}:
		defer func() { <-searchSlots }()
	default:
		w.Header().Set("Retry-After", "2")
		http.Error(w, "busy", http.StatusServiceUnavailable)
		return
	}
	search(w, r)
})`,
              caption: 'A buffered channel as a semaphore: a free slot or an instant `503`, never a growing queue.',
            },
          ],
          see: [{ story: 'abuse-defence', step: 3 }, { story: 'abuse-defence', step: 5 }],
          lessons: ['b5-traffic-load-shedding', 'l7-security-web', 'b5-scale-rate-limiting'],
        },
        {
          title: 'WAF rules, bot scores, false positives',
          blocks: [
            { kind: 'list', items: ['**WAF**: managed rules for known exploit shapes, custom rules for your app (`q` under 100 chars, `/admin` only from VPN), rate rules at the edge.', 'Roll rules like code: **log/count mode first**, then challenge, then block. Version control and review; a WAF typo is an outage.', '**Bot score** from many signals: network (datacenter vs residential, reputation), client (TLS and HTTP/2 fingerprint vs claimed browser), behaviour (perfect timing, sequential ids).', 'Respond in steps: allow, slow, challenge, block, or serve cached data to scrapers. Verify good crawlers the way their operators document (often reverse DNS), not by User-Agent.', '**False positives**: carrier NAT puts thousands of phones behind one IP. Prefer limits on accounts, sessions and API keys; give emergency rules an expiry.'] },
            { kind: 'tip', text: 'Dashboard: **edge requests next to origin requests**, blocks per rule, 429s per identity, login failure ratio, cost per hour, and checkout conversion by network. Rehearse the "strictest mode" runbook in a game day.' },
          ],
          see: [{ story: 'abuse-defence', step: 6 }, { story: 'abuse-defence', step: 7 }, { story: 'abuse-defence', step: 9 }, { story: 'abuse-defence', step: 10 }],
          lessons: ['b8-design-rate-limiter', 'l5-rate-limiting'],
        },
      ],
    },
    {
      title: 'Audit Logging',
      story: 'audit-logging',
      cards: [
        {
          title: 'An audit event is not a log line',
          blocks: [
            {
              kind: 'table',
              head: ['', 'App log', 'Audit event'],
              rows: [
                ['Reader', 'Engineers debugging', 'Customers, security, auditors'],
                ['Shape', 'Free-form', 'Fixed schema'],
                ['Sampling', 'Fine when noisy', 'Never'],
                ['Kept', 'Days to weeks', 'Months to years, by obligation'],
                ['A missing one', 'Shrug', 'A defect'],
              ],
            },
            {
              kind: 'code',
              code: `type AuditEvent struct {
	ID         string    // unique, so receivers can drop duplicates
	At         time.Time // server clock
	Actor      string    // "user:41", "svc:payroll-sync"
	OnBehalfOf string    // set when support acts as a customer
	Action     string    // "payee.bank_account.update"
	Target     string    // "payee:88"
	TenantID   string
	Outcome    string   // "success", "denied", "error"
	Changed    []string // field names, not values
	RequestID  string
}`,
              caption: 'Record denied attempts too. Store which fields changed, not before-and-after copies, or the audit log becomes a second database of personal data.',
            },
          ],
          see: [{ story: 'audit-logging', step: 0 }, { story: 'audit-logging', step: 1 }],
          lessons: ['l3-slog-basics', 'b7-sec-authz-models'],
        },
        {
          title: 'Make it survive the people it watches',
          blocks: [
            { kind: 'steps', items: ['**Outbox**: insert the event in the same transaction as the change. Both commit or neither does.', 'A relay ships outbox rows in order, at least once; receivers dedupe on event id.', '**Separate** store in another account, owned by security; the relay can only append. No app role or DB admin can update or delete.', '**Hash chain**: each entry hashes its body plus the previous hash. Editing or removing one breaks every later hash.', '**Anchor**: regularly sign the latest hash and publish it elsewhere; a chain alone cannot reveal a cut-off tail.', '**WORM archive** (for example S3 Object Lock, compliance mode) with retention set by your obligations; test with short retention first, because compliance locks cannot be shortened.'] },
            {
              kind: 'code',
              code: `func chainHash(prev [32]byte, body []byte) [32]byte {
	h := sha256.New()
	h.Write(prev[:])
	h.Write(body)
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}`,
              caption: 'Tamper-evident, not tamper-proof: deletion is still possible, but a scheduled verifier against the published anchor detects it.',
            },
          ],
          see: [{ story: 'audit-logging', step: 2 }, { story: 'audit-logging', step: 3 }, { story: 'audit-logging', step: 4 }, { story: 'audit-logging', step: 5 }],
          lessons: ['l5-outbox', 'l7-security-crypto'],
        },
        {
          title: 'Who reads it, and is it working?',
          blocks: [
            { kind: 'list', items: ['Reading the audit log needs its own permission, and **every read is itself audited**.', 'Customers get a tenant-filtered audit page and export or stream to their SIEM; enterprise buyers ask for it.', '**Separation of duties**: operators of the system cannot alter its trail; readers of the trail cannot change the system.', 'Support "view as customer": actor, on-behalf-of, a required ticket, and an event for every **sensitive page viewed**, so a breach report can say exactly what was seen.'] },
            { kind: 'table', head: ['Monitor', 'Catches'], rows: [['Relay lag, outbox depth', 'A stuck pipeline (the outbox keeps changes flowing meanwhile)'], ['Sequence gaps per tenant', 'Lost or deleted events'], ['Verifier last success', 'A broken chain or a dead verifier'], ['Daily audit count vs app metrics per action', 'A silent drop: a bug or an attack'], ['Sample restores from WORM', 'An archive nobody can read']] },
          ],
          see: [{ story: 'audit-logging', step: 6 }, { story: 'audit-logging', step: 7 }, { story: 'audit-logging', step: 8 }],
          lessons: ['b7-sec-authz-models', 'l7-logging-production', 'b4-dtx-outbox-cdc'],
        },
      ],
    },
    {
      title: 'Enterprise Identity: SSO & Provisioning',
      story: 'enterprise-identity',
      cards: [
        {
          title: 'SSO per tenant: SAML or OIDC',
          blocks: [
            {
              kind: 'table',
              head: ['', 'SAML 2.0', 'OpenID Connect'],
              rows: [
                ['Statement', 'Signed XML assertion', 'Signed JWT ID token'],
                ['Travels', 'Browser POSTs it to your ACS URL', 'Browser brings a code; your server swaps it (PKCE + secret) over a back channel'],
                ['Verify', 'Signature with that tenant\'s cert, audience, recipient, time window, InResponseTo; remember assertion ids', 'Signature with the IdP\'s published keys, `iss`, `aud`, `exp`, `nonce`'],
                ['Trap', 'XML signature wrapping: use a maintained library, never parse by hand', 'Keying users by email; use issuer + subject'],
              ],
            },
            { kind: 'list', items: ['Route sign-in by email domain **only after the tenant proves the domain** (DNS TXT). Otherwise anyone could claim `gmail.com`.', 'One SSO connection record per tenant, with an **enforce SSO** switch that turns passwords off for its users.', 'Track each tenant\'s IdP signing-certificate expiry and warn their admins weeks ahead.'] },
          ],
          see: [{ story: 'enterprise-identity', step: 1 }, { story: 'enterprise-identity', step: 2 }, { story: 'enterprise-identity', step: 3 }, { story: 'enterprise-identity', step: 10 }],
          lessons: ['b7-sec-oauth-oidc', 'l5-authn-basics'],
        },
        {
          title: 'Joiners, movers, leavers: SCIM',
          blocks: [
            { kind: 'list', items: ['Just-in-time accounts only ever **add**. A disabled employee keeps every session and API token they already hold.', '**SCIM 2.0**: expose `/scim/v2/Users` and `/scim/v2/Groups`; the IdP calls them with a per-tenant bearer token on every directory change.', 'Deactivation in **one transaction**: disable the user, delete sessions, revoke personal keys, hand owned objects to a manager. Tenant-scoped and idempotent (IdPs retry and batch).', 'Only works if sessions are **revocable**: short lifetimes or a server-side store.', 'Monitor SCIM errors per tenant, time from IdP change to your change, SSO failures by reason (clock skew, expired cert).'] },
            { kind: 'tip', text: 'Passkeys (WebAuthn) for tenants without an IdP: you store only a public key, and the credential is bound to your domain, so look-alike sites get nothing. Make recovery deliberate.' },
          ],
          see: [{ story: 'enterprise-identity', step: 4 }, { story: 'enterprise-identity', step: 5 }, { story: 'enterprise-identity', step: 6 }, { story: 'enterprise-identity', step: 10 }],
          lessons: ['l5-authn-middleware', 'b7-sec-sessions-jwt'],
        },
        {
          title: 'API keys with a lifecycle',
          blocks: [
            {
              kind: 'code',
              code: `func newAPIKey() (key string, hash [32]byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", hash, err
	}
	key = "tsk_live_" + base64.RawURLEncoding.EncodeToString(b)
	return key, sha256.Sum256([]byte(key)), nil
}`,
              caption: 'Show the key once; store only the hash. A fast hash is fine for a long random key, unlike a password. The prefix lets secret scanners spot leaks.',
            },
            { kind: 'list', items: ['**Scope** each key and give it an **expiry**.', 'Record **last used** (time, IP; at most once a minute per key) so customers can delete keys nobody uses.', '**Rotate with overlap**: create, deploy, watch the old key\'s last-used stop moving, revoke.', 'Integrations belong to **tenant-owned service accounts**, not a person who may leave. Better: short-lived tokens via OAuth client credentials or workload identity federation.', 'Audit every create, revoke and use from a new IP.'] },
          ],
          see: [{ story: 'enterprise-identity', step: 7 }, { story: 'enterprise-identity', step: 8 }, { story: 'enterprise-identity', step: 9 }],
          lessons: ['l7-secrets', 'b7-sec-authz-models'],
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
                { value: '≤ ~1 month', label: 'GDPR expects erasure without undue delay, generally within a month; page well before' },
                { value: 'max retention', label: 'Worst-case deletion time = longest retention of any store holding personal data' },
                { value: '~1 in 200', label: 'Share of leaked pairs that work in a stuffing attack, thanks to reuse (illustrative)' },
                { value: '< 5 min', label: 'Target from IdP deactivation to sessions and keys revoked via SCIM (illustrative)' },
                { value: '32 bytes + prefix', label: 'API key: random, shown once, stored as SHA-256' },
                { value: 'never sampled', label: 'Audit events; kept months searchable, years archived, as obligations require' },
              ],
            },
          ],
          see: [{ story: 'authentication', step: 1 }, { story: 'encryption-secrets', step: 5 }, { story: 'privacy-engineering', step: 3 }, { story: 'enterprise-identity', step: 8 }],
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
                { see: 'An erased user reappears after a restore', likely: 'Backups hold them; deletions not re-applied', act: 'Deletion ledger of ids re-applied in the restore runbook; short backup expiry' },
                { see: 'Canary sweep finds an erased marker', likely: 'A store missing from the data map (logs, a vendor)', act: 'Add it as an eraser; stop logging bodies; redact at the logger' },
                { see: 'Origin flooded while the edge looks calm', likely: 'Attacker found the origin IP', act: 'Accept only edge ranges plus mTLS or a secret header; new origin IP' },
                { see: 'Pods scale 12 → 80 with no rise in orders', likely: 'Layer 7 attack on uncacheable endpoints', act: 'Edge caching, request bounds, slots per endpoint, cap autoscaling' },
                { see: 'Audit rows missing for a known change', likely: 'Record written outside the transaction, or edited by an attacker', act: 'Outbox in the same transaction; append-only store in another account; hash chain + anchors' },
                { see: 'Ex-employee still uses the app', likely: 'JIT accounts with no deprovisioning; long sessions; personal keys', act: 'SCIM deactivation that deletes sessions and revokes keys' },
                { see: 'Nightly integration breaks when someone leaves', likely: 'Integration key owned by a person', act: 'Tenant-owned service account, short-lived tokens' },
              ],
            },
          ],
          see: [{ story: 'authentication', step: 2 }, { story: 'authorization', step: 3 }, { story: 'encryption-secrets', step: 8 }, { story: 'privacy-engineering', step: 6 }, { story: 'abuse-defence', step: 3 }, { story: 'enterprise-identity', step: 5 }],
          lessons: ['b7-sec-owasp-api', 'b7-sec-threat-modeling'],
        },
      ],
    },
  ],
}
