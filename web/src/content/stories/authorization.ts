import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const blue = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'browser', x: -10, y: -5, label: 'Member, team Blue', sub: 'workspace 7', ...extra,
})
const red = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'browser', x: -12, y: 4, label: 'Member, team Red', sub: 'workspace 9', ...extra,
})
const api = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -1, y: 0, label: 'Files API', sub: 'Go service', go: 'http.Server', tags, ...extra,
})
const db = (sub = 'files of every team', tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 7, y: 0, label: 'files db', sub, tags, ...extra,
})
const policy = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'auth', x: -1, y: -7, label: 'Policy decision', sub: 'may X do Y to Z?', tags, ...extra,
})
const worker = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: -1, y: 7, label: 'Export worker', sub: 'builds zip exports', go: 'goroutine', tags, ...extra,
})
const audit = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'log', x: 8, y: -8, label: 'Audit log', sub: 'append-only', ...extra,
})
const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const base = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ba: link('blue', 'api', extra.ba),
  ra: link('red', 'api', extra.ra),
  ad: link('api', 'db', extra.ad),
})
const normal = (rate = 1.5) => [
  { route: ['ba', 'ad'], rate, back: true },
  { route: ['ra', 'ad'], rate, back: true },
]

export const story: Story = {
  id: 'authorization',
  part: 'security',
  title: 'Authorization',
  summary: 'Deciding what you may do: check every request, roles and ownership, least privilege.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'leaks', label: 'Cross-team reads / day', unit: 'count', good: 'low' },
    { id: 'covered', label: 'Routes with an authz check', unit: 'pct', good: 'high' },
    { id: 'blast', label: 'Tables one bug can reach', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'mine', label: 'the request we follow' },
    { kind: 'fail', label: 'denied' },
    { kind: 'heavy', label: 'bulk read' },
    { kind: 'write', label: 'audit entry' },
    { kind: 'msg', label: 'job' },
  ],
  goals: [
    { text: 'Why "logged in" is not "allowed": broken object-level authorization', step: 0 },
    { text: 'Scoping every lookup to the caller, and where checks go in Go middleware', step: 2 },
    { text: 'Roles (RBAC) versus ownership, attributes and relationships', step: 5 },
    { text: 'Testing authorization as a matrix, and caching decisions safely', step: 6 },
    { text: 'Least privilege for services, and the confused deputy', step: 8 },
    { text: 'Defence in depth: row-level security and audit logs', step: 10 },
  ],
  steps: [
    {
      short: 'Change the id',
      chapter: 'problem',
      title: 'Logged in is not the same as allowed',
      body: [
        'Our Go files API serves many teams from one database. A member of team Red downloads their own file at `/files/5120`, then edits the URL to `/files/5121`. The API returns it. It belongs to team Blue.',
        'The handler checked that the caller had a valid session. It never checked that *this file* was theirs. This is **broken object-level authorization** (often called IDOR), the first item on the OWASP API Security Top 10.',
      ],
      callout: { kind: 'warn', text: 'Ids in URLs are not secrets. Sequential, random or UUID: assume a caller will try ids that are not theirs.' },
      predict: {
        question: 'The handler only checks that the session is valid. What happens when a member of team Red changes `/files/5120` to `/files/5121`?',
        hint: 'Which part of the code ever compares the file\'s team with the caller\'s team?',
      },
      metrics: { leaks: 140, covered: 30, blast: 40 },
      scene: {
        entities: {
          blue: blue(),
          red: red({ tags: [{ text: 'GET /files/5121', tone: 'red', icon: 'alert' }] }),
          api: api([{ text: 'session only', tone: 'amber', icon: 'unlock' }]),
          db: db(),
        },
        links: base(),
        flows: [{ route: ['ba', 'ad'], rate: 1.2, back: true }, { route: ['ra', 'ad'], kind: 'mine', rate: 1.4, back: true }],
      },
    },
    {
      short: 'Scope it',
      chapter: 'solution',
      title: 'Every lookup carries the caller',
      body: [
        'Fetch the file *and* its owner in one query: `WHERE id = $1 AND workspace_id = $2`, with the workspace taken from the verified session, never from the request body. For a file in someone else\'s workspace the query finds nothing.',
        'Answer `404 Not Found`, not `403`, so the caller cannot even learn the file exists. And fail closed: a missing check should mean *no access*, not full access.',
      ],
      callout: { kind: 'tip', text: 'Put the scoping in the data layer (a `FilesFor(workspaceID)` repository), so a new handler cannot forget it.' },
      predict: {
        question: 'Red asks for a file that exists but belongs to Blue. Should the API answer `403 Forbidden` or `404 Not Found`?',
        hint: 'Think about what each answer teaches someone who is probing ids.',
      },
      changes: ['~ Query scoped to caller workspace', '~ Other teams get 404', '~ Cross-team reads 140 → 0 on this route'],
      metrics: { leaks: 30, covered: 55, blast: 40 },
      scene: {
        entities: {
          blue: blue(),
          red: red({ tags: [{ text: '404 for 5121', tone: 'gray', icon: 'ban' }] }),
          api: api([{ text: 'AND workspace_id', tone: 'green', icon: 'filter' }]),
          db: db(),
        },
        links: base({ ra: { fail: 0.5 } }),
        flows: [{ route: ['ba', 'ad'], rate: 1.5, back: true }, { route: ['ra'], pattern: ['req', 'fail'], rate: 1.6 }],
      },
      go: {
        code: `func (s *Server) getFile(w http.ResponseWriter, r *http.Request) {
	user := UserFrom(r.Context()) // set by the auth middleware
	var f File
	err := s.db.QueryRowContext(r.Context(),
		"SELECT id, name, size FROM files WHERE id = $1 AND workspace_id = $2",
		r.PathValue("id"), user.WorkspaceID,
	).Scan(&f.ID, &f.Name, &f.Size)
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r) // not yours looks the same as not there
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(f)
}`,
        caption: 'The owner check is part of the query itself. Missing and forbidden produce the same `404`, so probing ids teaches the caller nothing.',
        lesson: 'l5-authz',
      },
    },
    {
      short: 'Middleware',
      chapter: 'technique',
      title: 'Where checks live in a Go service',
      body: [
        'Think in layers. **Authentication middleware** runs first on every route: it verifies the cookie or token and puts the user in the request context. **Coarse authorization** ("only admins may call `/admin/*`") can also be middleware, because it needs only the user and the route.',
        '**Object checks** cannot be middleware: the middleware has not loaded the file yet. They belong in the handler or the data layer, where the object is known. Make the safe path the default: wrap the whole mux so new routes are authenticated unless someone explicitly marks them public.',
      ],
      callout: { kind: 'insight', text: 'Order matters: authenticate, then authorize, then do the work. A check that runs after the write has already happened is a log line, not a guard.' },
      changes: ['+ Auth middleware on the whole mux', '+ Role middleware on admin routes', '~ Routes with a check 55% → 100%'],
      metrics: { leaks: 4, covered: 100, blast: 40 },
      scene: {
        entities: {
          blue: blue(),
          red: red(),
          api: api([{ text: 'authn → authz → handler', icon: 'layers', tone: 'green' }]),
          db: db(),
          policy: policy([{ text: 'role check', icon: 'shield' }], { state: 'new' }),
        },
        links: { ...base(), ap: link('api', 'policy', { style: 'dashed' }) },
        flows: [...normal(1.4), { route: ['ap'], kind: 'msg', rate: 0.8, bounce: true }],
      },
      go: {
        code: `func RequireRole(role string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := UserFromContext(r.Context())
		if !ok {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if !user.HasRole(role) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// mux.Handle("POST /admin/users", RequireRole("admin", createUser))`,
        caption: 'A middleware is a function from `http.Handler` to `http.Handler`. `401` means "we do not know who you are"; `403` means "we know, and no".',
        lesson: 'l5-authn-middleware',
      },
    },
    {
      short: 'Extra fields',
      chapter: 'problem',
      title: 'The request that promoted itself',
      body: [
        'A member updates their display name with `PATCH /me`. The handler decodes the JSON straight into the `User` struct and saves it. So the member sends `{"name": "Sam", "role": "owner"}` and becomes the workspace owner.',
        'This is **mass assignment**: the API trusted the client to say which fields to change. Fix it with a separate input type that holds only the fields this endpoint may change. Roles change only through an admin-only endpoint.',
        'The same trust mistake comes in other shapes: a role read from a plain cookie, a hidden form field, or an `X-User-Role` header that any client can set. Every authorization input must come from the server\'s own records or from a token whose signature you verified.',
      ],
      callout: { kind: 'tip', text: 'The same applies to responses: return a view type, not the database struct, so fields like `pw_hash` never leak out.' },
      changes: ['+ profileUpdate input type', '− Decoding into User', '~ role changes: admin endpoint only'],
      metrics: { leaks: 4, covered: 100, blast: 40 },
      scene: {
        entities: {
          blue: blue(),
          red: red({ tags: [{ text: '"role": "owner"', tone: 'red', icon: 'alert' }] }),
          api: api([{ text: 'allow-listed fields', tone: 'green', icon: 'filter' }]),
          db: db(),
        },
        links: base({ ra: { fail: 0.4 } }),
        flows: [{ route: ['ba', 'ad'], rate: 1.4, back: true }, { route: ['ra'], pattern: ['mine', 'fail'], rate: 1.4 }],
      },
      go: {
        code: `// Only what a member may change about themselves.
type profileUpdate struct {
	Name     *string \`json:"name"\`
	Timezone *string \`json:"timezone"\`
}

func (s *Server) patchMe(w http.ResponseWriter, r *http.Request) {
	var in profileUpdate
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields() // "role" is rejected, not ignored
	if err := dec.Decode(&in); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	s.users.UpdateProfile(r.Context(), UserFrom(r.Context()).ID, in)
	w.WriteHeader(http.StatusNoContent)
}`,
        caption: 'A small input struct is an allow-list. `DisallowUnknownFields` turns an unexpected field into a `400` instead of silently dropping it.',
        lesson: 'b7-sec-owasp-api',
      },
    },
    {
      short: 'Roles',
      chapter: 'technique',
      title: 'Roles: kinds of people, not lists of people',
      body: [
        'Inside one team, people need different powers: some only view, some upload and edit, a few manage members and billing. Listing permissions per person does not scale. Group them into **roles** (viewer, editor, admin) and give each member a role per workspace. This is **role-based access control** (RBAC).',
        'Roles are easy to explain and easy to audit: "who can delete files?" is a question about one table.',
      ],
      changes: ['+ Roles: viewer, editor, admin', '~ Each member has a role per workspace'],
      metrics: { leaks: 2, covered: 100, blast: 40 },
      scene: {
        entities: {
          blue: blue({ tags: [{ text: 'editor', icon: 'users' }] }),
          red: red({ tags: [{ text: 'viewer', icon: 'eye' }] }),
          api: api([{ text: 'RBAC', icon: 'shield' }]),
          db: db('files + memberships'),
          policy: policy([{ text: 'viewer → read', icon: 'list' }]),
        },
        links: { ...base({ ra: { fail: 0.3 } }), ap: link('api', 'policy', { style: 'dashed' }) },
        flows: [
          { route: ['ba', 'ad'], rate: 1.4, back: true },
          { route: ['ra'], pattern: ['req', 'req', 'fail'], rate: 1.2 },
          { route: ['ap'], kind: 'msg', rate: 0.7, bounce: true },
        ],
      },
    },
    {
      short: 'Beyond roles',
      chapter: 'tradeoff',
      title: 'Ownership, attributes and sharing',
      body: [
        'Roles cannot say "you may delete files *you uploaded*", or "contractors may read only until their contract ends", or "this folder is shared with the design group". Those rules depend on the object and the situation.',
        '**Ownership** checks compare the object\'s owner with the caller. **Attribute-based** rules (ABAC) combine attributes of user, object and context. **Relationship-based** rules (ReBAC) follow a chain: file in folder, folder shared with group, user in group. Whichever you pick, decide in **one place** that every service calls, and enforce in each service.',
      ],
      callout: { kind: 'insight', text: 'Most real systems mix them: roles for the broad strokes, ownership or relationships for individual objects.' },
      changes: ['+ Ownership and attribute rules', '+ One policy function, called everywhere', '~ Decisions logged centrally'],
      metrics: { leaks: 1, covered: 100, blast: 40 },
      scene: {
        entities: {
          blue: blue({ tags: [{ text: 'owner of 5120', icon: 'user' }] }),
          red: red({ tags: [{ text: 'shared via group', icon: 'users' }] }),
          api: api([{ text: 'asks the policy', icon: 'search' }]),
          db: db('files, folders, shares'),
          policy: policy([{ text: 'role + owner + share', icon: 'merge', tone: 'green' }], { label: 'Policy engine' }),
        },
        links: { ...base(), ap: link('api', 'policy') },
        flows: [...normal(1.2), { route: ['ap'], kind: 'msg', rate: 1.2, bounce: true }],
      },
    },
    {
      short: 'Test, cache',
      chapter: 'technique',
      title: 'Prove the rules, and keep them fast',
      body: [
        'A policy is code, and the bugs that matter are the *allows* nobody meant. Test it as a matrix: every role, against every action, on objects the caller owns, objects in their workspace, and objects in **another** workspace. The cross-tenant rows are the ones that catch leaks. Add one more test that walks the router and fails if any route is registered without a check.',
        'Asking the policy on every request costs a hop. Cache decisions briefly, keyed by user, action and object, and accept the price: a member removed from a team keeps access until the cache entry expires. Pick that window on purpose (seconds, not hours) and flush it on role changes. If the policy service is unreachable, deny. A slow "no" is a bad day; a fast "yes" to everyone is a breach.',
      ],
      callout: { kind: 'insight', text: 'Run the policy as a library or sidecar next to each service when you can. A central decision point should not become a central single point of failure on every request.' },
      predict: {
        question: 'Policy decisions are cached for 30 seconds and nothing flushes them. An admin removes a member from team Blue. How long can that member still read Blue\'s files?',
        hint: 'The cache does not know the membership changed unless someone tells it.',
      },
      changes: ['+ Role × action × tenant test matrix', '+ Route-coverage test in CI', '+ Decisions cached 30 s, flushed on change', '~ Policy unreachable → deny'],
      metrics: { leaks: 1, covered: 100, blast: 40 },
      scene: {
        entities: {
          blue: blue(),
          red: red({ tags: [{ text: 'cross-team: denied', tone: 'gray', icon: 'ban' }] }),
          api: api([{ text: 'cached decisions', icon: 'clock' }]),
          db: db('files, folders, shares'),
          policy: policy([{ text: 'cache 30 s', icon: 'timer' }, { text: 'down → deny', icon: 'ban', tone: 'amber' }], { label: 'Policy engine' }),
          tests: { kind: 'ci', x: 9, y: -7, label: 'Authz test matrix', sub: 'runs on every PR', state: 'new', tags: [{ text: '3 roles × 6 actions', icon: 'list', tone: 'green' }] },
        },
        links: { ...base({ ra: { fail: 0.4 } }), ap: link('api', 'policy'), tp: link('tests', 'policy', { style: 'dashed', label: 'tests' }) },
        flows: [
          { route: ['ba', 'ad'], rate: 1.3, back: true },
          { route: ['ra'], pattern: ['req', 'fail'], rate: 1.2 },
          { route: ['ap'], kind: 'msg', rate: 0.6, bounce: true },
          { route: ['tp'], kind: 'msg', rate: 1.4, bounce: true },
        ],
      },
      go: {
        code: `func TestCanRead(t *testing.T) {
	file := File{ID: 5121, WorkspaceID: 7, OwnerID: 42}
	tests := []struct {
		name string
		user User
		want bool
	}{
		{"owner", User{ID: 42, WorkspaceID: 7, Role: "viewer"}, true},
		{"editor, same team", User{ID: 8, WorkspaceID: 7, Role: "editor"}, true},
		{"admin, other team", User{ID: 9, WorkspaceID: 9, Role: "admin"}, false},
		{"member, no role", User{ID: 10, WorkspaceID: 7}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := CanRead(tt.user, file); got != tt.want {
				t.Errorf("CanRead(%s) = %v, want %v", tt.name, got, tt.want)
			}
		})
	}
}`,
        caption: 'A table-driven test makes the policy readable as a grid. The "admin, other team" row matters most: a powerful role must still stop at the tenant boundary.',
        lesson: 'l3-table-tests',
      },
    },
    {
      short: 'God account',
      chapter: 'case',
      title: 'Case: the worker that could read everything',
      body: [
        'The export worker connects to the database as the owner account, because that was quickest to set up. A search filter in one export type has a SQL injection bug.',
        'An attacker uses it to dump not just files but the users table, API keys and billing details, because the worker could read every table. The bug was small; the **blast radius** was the whole database.',
      ],
      callout: { kind: 'warn', text: 'A credential is worth what it can reach. A shared owner account turns every bug in every service into a full breach.' },
      changes: ['+ Export worker on the owner account', '~ SQL injection in one filter', '~ 40 tables exposed'],
      metrics: { leaks: 1, covered: 100, blast: 40 },
      scene: {
        entities: {
          red: red({ tags: [{ text: 'crafted filter', tone: 'red', icon: 'bug' }] }),
          api: api(),
          worker: worker([{ text: 'db owner account', tone: 'red', icon: 'key' }], { state: 'hot', load: 0.9 }),
          db: db('all 40 tables', [{ text: 'dumped', tone: 'red', icon: 'alert' }]),
        },
        links: { ra: link('red', 'api'), aw: link('api', 'worker', { style: 'dashed' }), wd: link('worker', 'db', { via: [[7, 7]] }) },
        flows: [{ route: ['ra', 'aw'], kind: 'msg', rate: 0.8 }, { route: ['wd'], kind: 'heavy', rate: 2.5, back: true }],
      },
    },
    {
      short: 'Least privilege',
      chapter: 'solution',
      title: 'Least privilege',
      body: [
        'Give every service and every person only the access its job needs. The export worker gets its own database role that can `SELECT` from a files view and nothing else. Each service has its own credentials, so access can be traced and revoked one service at a time.',
        'The same injection bug now reaches only rows the worker could already read. Attempts to touch anything else fail with a permission error and raise an alert.',
      ],
      callout: { kind: 'tip', text: 'Apply it to people too: no standing admin access, short-lived elevation with an approval, and regular reviews of who has what.' },
      changes: ['~ Worker: owner → read-only role on one view', '+ One credential per service', '~ Tables reachable 40 → 1'],
      metrics: { leaks: 1, covered: 100, blast: 1 },
      scene: {
        entities: {
          red: red(),
          api: api(),
          worker: worker([{ text: 'read-only: files view', tone: 'green', icon: 'lock' }]),
          db: db('worker sees 1 view', [{ text: 'other tables denied', tone: 'green', icon: 'ban' }]),
        },
        links: { ra: link('red', 'api'), aw: link('api', 'worker', { style: 'dashed' }), wd: link('worker', 'db', { via: [[7, 7]], fail: 0.3 }) },
        flows: [{ route: ['ra', 'aw'], kind: 'msg', rate: 0.8 }, { route: ['wd'], pattern: ['req', 'req', 'fail'], rate: 1.5 }],
      },
    },
    {
      short: 'Deputy',
      chapter: 'case',
      title: 'Case: acting on someone else\'s behalf',
      body: [
        'A member of team Red asks for "export files 5120, 5121, 5122". The API queues the job; the worker builds the zip using *its own* access, which covers every workspace. Team Blue\'s file ends up in Red\'s zip. The worker was tricked into using its power for someone who had none: a **confused deputy**.',
        'Fix: carry the user\'s identity with the job (their user and workspace id, or a narrower token exchanged for theirs) and run the same policy check *as that user* inside the worker. The worker\'s own powers are for work no user asked for, such as cleanup.',
      ],
      callout: { kind: 'insight', text: 'Every hop that acts for a user must check what that user may do, not what the service may do.' },
      predict: {
        question: 'Red asks for an export of three file ids, one of them Blue\'s. The worker can read every workspace. Whose permissions decide what ends up in the zip?',
        hint: 'Look at what the job message carries to the worker.',
      },
      changes: ['~ Jobs carry user + workspace', '+ Worker checks the policy as the user', '~ 5121 dropped from Red\'s export'],
      metrics: { leaks: 0, covered: 100, blast: 1 },
      scene: {
        entities: {
          red: red({ tags: [{ text: 'export 5120–5122', icon: 'file' }] }),
          api: api(),
          worker: worker([{ text: 'acts as user', tone: 'green', icon: 'id' }]),
          db: db('worker sees 1 view'),
          policy: policy([{ text: 'Red may read 5121?', icon: 'search' }], { x: 7, y: -7 }),
        },
        links: {
          ra: link('red', 'api'),
          aw: link('api', 'worker', { style: 'dashed', label: 'job + user' }),
          wd: link('worker', 'db', { via: [[7, 7]] }),
          wp: link('worker', 'policy', { via: [[-6, 7], [-6, -7]], style: 'dashed' }),
        },
        flows: [
          { route: ['ra', 'aw'], kind: 'msg', rate: 0.8 },
          { route: ['wp'], pattern: ['msg', 'fail'], rate: 0.8 },
          { route: ['wd'], rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Depth',
      chapter: 'technique',
      title: 'A second lock, and a written record',
      body: [
        'Application checks live in code, and one forgotten `AND workspace_id = …` brings the leak back. Add a second layer in the database: PostgreSQL **row-level security** filters every query by a policy, using a setting the app sets per transaction. Even `SELECT * FROM files` returns only the caller\'s rows.',
        'Two traps: superusers and roles with `BYPASSRLS` skip these policies, and so does the table owner unless the table is set to `FORCE ROW LEVEL SECURITY`, so the app must not connect as either. With a connection pool, set the workspace with `SET LOCAL` inside each transaction, so one request\'s setting never leaks into the next request on the same connection.',
        'Then record who read or changed sensitive data, when and from where, in an **audit log** that the people being audited cannot edit: append-only, stored apart from the app database, and kept as long as your compliance rules say. It answers "who opened this file?" after an incident, and it feeds alerts: a support account reading 3,000 files in five minutes deserves a look.',
      ],
      callout: { kind: 'tip', text: 'Log denials too. A burst of `403`s and `404`s from one account is often the first sign someone is probing ids.' },
      changes: ['+ Row-level security policy', '+ Append-only audit log', '+ Alerts on unusual access'],
      metrics: { leaks: 0, covered: 100, blast: 1 },
      scene: {
        entities: {
          blue: blue(),
          red: red(),
          api: api([{ text: 'app checks', icon: 'shield' }]),
          db: db('row-level security', [{ text: 'filters by workspace', tone: 'green', icon: 'filter' }]),
          audit: audit({ state: 'new', tags: [{ text: 'who, what, when', icon: 'eye' }] }),
        },
        links: { ...base(), aa: link('api', 'audit', { via: [[-1, -7]] }) },
        flows: [...normal(1.4), { route: ['aa'], kind: 'write', rate: 1.2 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Authorization runs on every request, for every object. Scope lookups to the caller and fail closed. Authenticate in middleware, check roles in middleware, check objects where the object is loaded. Allow-list writable fields. Use roles for kinds of people and ownership, attributes or relationships for individual objects, decided in one place. Give each service the least access it needs, act as the user, and back it all with row-level security and an audit log.',
        'Access rules protect data from the wrong *callers*. Protecting it from the wrong *readers* of wires, disks and backups is the next story: **Encryption & Secrets**.',
      ],
      metrics: { leaks: 0, covered: 100, blast: 1 },
      scene: {
        entities: {
          blue: blue(),
          red: red(),
          api: api([{ text: 'checked every request', icon: 'check', tone: 'green' }]),
          db: db('row-level security'),
          policy: policy([{ text: 'one place', icon: 'shield' }]),
          worker: worker([{ text: 'least privilege', icon: 'lock' }]),
          audit: audit(),
        },
        links: {
          ...base(),
          ap: link('api', 'policy'),
          aw: link('api', 'worker', { style: 'dashed' }),
          aa: link('api', 'audit', { via: [[3, -4], [8, -4]] }),
        },
        flows: [...normal(1.2), { route: ['ap'], kind: 'msg', rate: 0.8, bounce: true }, { route: ['aa'], kind: 'write', rate: 0.8 }],
      },
    },
  ],
  lessons: ['l5-authz', 'l5-authn-middleware', 'l3-middleware-pattern', 'b7-sec-authz-models', 'b7-sec-owasp-api', 'l3-table-tests'],
  goTakeaway:
    'In Go, authorization is a mix of middleware and plain function calls. Authentication middleware stores the user in `r.Context()`; small wrappers like `RequireRole` guard whole route groups on the `http.ServeMux`; and object checks happen where the object is loaded, ideally inside a repository whose methods all take the caller (`files.Get(ctx, user, id)`), so an unscoped query is hard to write. Decode requests into small input structs rather than database models, keep the policy as one well-tested function or service, and give each binary its own database credentials with only the grants it needs.',
  modelNote: 'A conceptual model: leak counts and table numbers are illustrative, packets are slowed down, and policy calls are shown as network hops even when they run in-process.',
  thinking: {
    model:
      'Every request is a sentence: *subject* may do *action* to *object*. Authentication fills in the subject; authorization must check all three, on every request, at the moment the object is known. Anything the client sends is a claim, not a fact, until the server checks it against its own records.',
    questions: [
      'Where does this request\'s subject come from: a verified session or token, or something the client could have edited?',
      'Is the object scoped to the caller in the query itself, or loaded first and checked later (or never)?',
      'If a check is missing or the policy service is down, does the code deny or allow?',
      'When this service acts for a user (a job, a call to another service), whose permissions does it use?',
      'If this service\'s credentials leaked or it had an injection bug, what could it reach?',
      'After an incident, could we answer who accessed what, and how fast could we revoke access?',
    ],
    approach: [
      'Write down the tenant invariant ("every row belongs to one workspace; nobody crosses it except named support flows").',
      'Walk each route and mark where the subject, action and object are each known; put the object check exactly there.',
      'Make the safe path the default: authenticated-by-default routing, repositories that require the caller, deny on error.',
      'Shrink every credential to the job: one identity per service, narrow grants, short-lived human elevation.',
      'Prove it with a role × action × tenant test matrix, then back it with row-level security and an audit log.',
    ],
    rulesOfThumb: [
      'Deny by default and on error; an authorization failure should be loud and safe, never quiet and open.',
      'Prefer a 404 for objects in another tenant; use 403 when the caller may know the object exists but may not act on it.',
      'Roles for kinds of people, ownership or relationships for individual objects; most real systems need both.',
      'A cached decision is a delayed revocation: keep the cache window short and flush it when memberships change.',
    ],
    misconceptions: [
      { myth: 'Random UUIDs in URLs make object checks unnecessary.', reality: 'Ids leak through links, logs, shares and browser history. Unguessable ids slow probing down; only a check on every request stops access.' },
      { myth: 'Checking roles in middleware covers authorization.', reality: 'Middleware runs before the object is loaded, so it can only check the route. Ownership and tenant checks must happen where the object is known.' },
    ],
    models: ['invariants-first', 'think-like-an-attacker', 'blast-radius'],
  },
}
