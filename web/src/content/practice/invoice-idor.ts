import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A multi-tenant billing app. A bakery's admin edits the number in an invoice URL
// and reads a dental clinic's invoice. The session check passed; nothing else was checked.
type E = Partial<SceneEntity>

const admin = (x: E = {}): SceneEntity => ({ kind: 'user', x: -12, y: -8, label: 'Bakery admin', sub: 'tenant: Harbor Bakery', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: -3.5, y: -1.5, label: 'billing API', sub: 'Go, 14 invoice routes', go: 'http.ServeMux', load: 0.3, ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 4, y: 6, label: 'invoices', sub: '1.9M rows, 1,400 tenants', load: 0.3, ...x })

interface Opts {
  a?: E
  p?: E
  d?: E
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
  /** replace the user → API hop (for a firewall in between) */
  front?: { links: Record<string, SceneLink>; route: string[] }
}

const scene = (o: Opts): Scene => ({
  entities: { admin: admin(o.a), api: api(o.p), db: db(o.d), ...o.extra?.entities },
  links: {
    ...(o.front?.links ?? { ua: { from: 'admin', to: 'api', label: 'GET /invoices/{id}' } }),
    ad: { from: 'api', to: 'db' },
    ...o.extra?.links,
  },
  flows: [
    { route: [...(o.front?.route ?? ['ua']), 'ad'], rate: 1, kind: 'mine', back: true },
    ...(o.extra?.flows ?? []),
  ],
})

const leaky: E = { tags: [{ text: 'logged in? ✓', tone: 'green', icon: 'check' }, { text: 'whose invoice? never asked', tone: 'red', icon: 'alert' }] }
const byIdOnly: E = { tags: [{ text: 'WHERE id = $1', tone: 'red', icon: 'search' }] }

export const item: Incident = {
  id: 'invoice-idor',
  kind: 'incident',
  title: 'One digit away',
  blurb: 'A customer edits the number in an invoice link and reads another company\'s bill.',
  part: 'security',
  level: 'beginner',
  minutes: 3,
  legend: [{ kind: 'mine', label: 'the request we follow' }, 'res', { kind: 'write', label: 'audit entry' }],
  gauges: [
    { key: 'exposed', label: 'Other tenants\' invoices readable' },
    { key: 'effort', label: 'What it takes to read one' },
    { key: 'covered', label: 'Invoice routes checked' },
  ],
  brief: [
    'A billing app serves 1,400 small businesses from one Go API and one `invoices` table. Every route sits behind middleware that checks the session cookie. The invoice page is `/invoices/58211`, and the handler loads it with `SELECT … FROM invoices WHERE id = $1`.',
    'A support ticket arrives from the admin of Harbor Bakery: "I changed 58211 to 58212 and got an invoice for Pine Street Dental. Should I be able to see this?" Ids are sequential, and the same pattern is used by all **14** invoice routes, including the PDF download and the CSV export.',
  ],
  ask: 'What is the fix?',
  start: {
    scene: scene({
      a: { tags: [{ text: '/invoices/58212 → Pine Street Dental', tone: 'red', icon: 'eye' }] },
      p: leaky,
      d: byIdOnly,
    }),
    values: { exposed: ['all 1.9M', 'bad'], effort: ['edit one digit', 'bad'], covered: ['0 of 14', 'bad'] },
  },
  options: [
    {
      text: 'Switch invoice ids to random UUIDs so nobody can guess them',
      verdict: 'bad',
      title: 'Harder to guess, still not checked',
      why: [
        'Random ids stop someone counting upwards, which is worth having. But ids do not stay secret: they travel in emailed links, PDFs forwarded to accountants, support tickets, browser history and CSV exports, and the payments API lists the invoice id of every payment.',
        'Anyone holding a leaked id still gets the invoice, because the server still never asks whose it is. An id is a name, not a permission.',
      ],
      scene: scene({
        a: { tags: [{ text: 'id from a forwarded email', tone: 'red', icon: 'mail' }] },
        p: leaky,
        d: { tags: [{ text: 'WHERE id = $1 (uuid)', tone: 'red', icon: 'search' }] },
      }),
      values: { exposed: ['every id that leaks', 'bad'], effort: ['find one leaked link', 'warn'], covered: ['0 of 14', 'bad'] },
      see: { story: 'authorization', step: 0 },
    },
    {
      text: 'Remove the invoice number from the URL bar and the links in the UI',
      verdict: 'bad',
      title: 'The UI is not the API',
      why: [
        'The web page no longer shows the id, but the browser still calls the API with it, and the call is one click away in the developer tools. Anyone with `curl` and a session cookie gets exactly what they got before.',
        'Hiding things in the interface is not access control. Every check that matters has to happen on the server, on every request.',
      ],
      scene: scene({
        a: { kind: 'browser', label: 'Bakery admin', tags: [{ text: 'curl /api/invoices/58212', tone: 'red', icon: 'eye' }] },
        p: leaky,
        d: byIdOnly,
      }),
      values: { exposed: ['all 1.9M', 'bad'], effort: ['one curl command', 'bad'], covered: ['0 of 14', 'bad'] },
      see: { story: 'authorization', step: 0 },
    },
    {
      text: 'Add a WAF rule that blocks anyone requesting more than 30 invoices a minute',
      verdict: 'bad',
      title: 'Stops the scanner, not the snooper',
      why: [
        'The rule blocks a bot that tries thousands of ids from one address. It does nothing for one person reading one invoice, which is all this ticket needed, or for a slow scan spread across many addresses.',
        'Rate limits are a good second layer against bulk scraping. They are not an answer to "may this user see this row?", and only the application knows that.',
      ],
      scene: scene({
        a: { tags: [{ text: '1 request a minute', tone: 'amber', icon: 'clock' }] },
        p: leaky,
        d: byIdOnly,
        extra: { entities: { waf: { kind: 'firewall', x: -1.5, y: -13.5, label: 'WAF', sub: 'max 30 req/min', state: 'new', tags: [{ text: 'passes: under the limit', tone: 'amber', icon: 'shield' }] } } },
        front: {
          links: { uw: { from: 'admin', to: 'waf' }, wa: { from: 'waf', to: 'api', label: 'GET /invoices/{id}' } },
          route: ['uw', 'wa'],
        },
      }),
      values: { exposed: ['all, just slowly', 'bad'], effort: ['stay under 30 a minute', 'warn'], covered: ['0 of 14', 'bad'] },
      see: { story: 'abuse-defence', step: 6 },
    },
    {
      text: 'Scope the data query itself: load invoices by id AND the tenant from the verified session, and answer 404 when nothing matches',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        'The store method now takes the caller\'s tenant, read from the verified session and never from the URL, and the query is `WHERE id = $1 AND tenant_id = $2`. Someone else\'s invoice simply does not match, so the answer is **404**, the same as for an id that does not exist. A prober learns nothing, not even that 58212 exists.',
        'Because the tenant is a required parameter, a new route cannot forget it. Do the same for all 14 routes, add a test per route that asks for another tenant\'s id, and log those misses so a burst of them raises an alert. PostgreSQL row-level security can add a second lock in the database itself.',
      ],
      scene: scene({
        a: { tags: [{ text: '/invoices/58212 → 404', tone: 'green', icon: 'ban' }] },
        p: { tags: [{ text: 'tenant from session', tone: 'blue', icon: 'id' }] },
        d: { tags: [{ text: 'AND tenant_id = $2', tone: 'green', icon: 'shield' }] },
        extra: {
          entities: { audit: { kind: 'monitor', x: -12.5, y: 7.5, label: 'audit log', sub: 'cross-tenant misses', state: 'new', tags: [{ text: 'alert on bursts', tone: 'blue', icon: 'eye' }] } },
          links: { au: { from: 'api', to: 'audit', style: 'dashed' } },
          flows: [{ route: ['au'], rate: 0.5, kind: 'write' }],
        },
      }),
      values: { exposed: ['0', 'good'], effort: ['nothing to guess', 'good'], covered: ['14 of 14, each tested', 'good'] },
      see: { story: 'authorization', step: 1 },
      go: {
        code: `// The tenant comes from the verified session, never from the URL or body.
func (s *Store) Invoice(ctx context.Context, tenant TenantID, id int64) (Invoice, error) {
	var inv Invoice
	err := s.db.QueryRowContext(ctx,
		\`SELECT id, number, total_cents FROM invoices WHERE id = $1 AND tenant_id = $2\`,
		id, tenant,
	).Scan(&inv.ID, &inv.Number, &inv.TotalCents)
	if errors.Is(err, sql.ErrNoRows) {
		return Invoice{}, ErrNotFound // same answer for "missing" and "not yours"
	}
	return inv, err
}

func (h *Handler) getInvoice(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64) // a bad id matches nothing
	inv, err := h.store.Invoice(r.Context(), auth.Tenant(r.Context()), id)
	if errors.Is(err, ErrNotFound) {
		http.NotFound(w, r)
		return
	}
	h.render(w, inv, err)
}`,
        caption: 'Authorization lives in the data access: the tenant is a required argument, it comes from the session, and "not yours" looks exactly like "not found".',
        lesson: 'l5-authz',
      },
    },
    {
      text: 'In each handler, load the invoice, compare its tenant with the caller\'s, and return 403 if they differ',
      verdict: 'ok',
      title: 'Closed, if nobody forgets',
      why: [
        'Done on all 14 routes, this does stop the leak. But the check lives in each handler, after the row is already loaded, so every new route is one forgotten `if` away from the same bug, and the full invoice is in memory where a log line or error message can still spill it.',
        'A 403 also tells a prober "this invoice exists, it just isn\'t yours". Scoping the query and answering 404 closes the leak in one place and says nothing.',
      ],
      scene: scene({
        a: { tags: [{ text: '/invoices/58212 → 403', tone: 'amber', icon: 'lock' }] },
        p: { tags: [{ text: 'if inv.TenantID != caller', tone: 'amber', icon: 'filter' }, { text: '1 check per route', tone: 'amber', icon: 'list' }] },
        d: byIdOnly,
      }),
      values: { exposed: ['0 today', 'good'], effort: ['403 confirms the id exists', 'warn'], covered: ['14 of 14, by hand', 'warn'] },
      see: { story: 'authorization', step: 2 },
      go: {
        code: `func (h *Handler) getInvoice(w http.ResponseWriter, r *http.Request) {
	inv, err := h.store.InvoiceByID(r.Context(), r.PathValue("id"))
	if err != nil {
		h.fail(w, err)
		return
	}
	if inv.TenantID != auth.Tenant(r.Context()) {
		http.Error(w, "forbidden", http.StatusForbidden) // one handler of 14
		return
	}
	h.render(w, inv, nil)
}`,
        caption: 'This works, but the safety depends on every handler repeating the check after the row is loaded.',
        lesson: 'l5-authz',
      },
    },
  ],
  thinking: [
    'The server knows who is asking. Does it ever check that the thing asked for belongs to them?',
    'Where does the tenant come from: the verified session, or something the client sent?',
    'Is the check in one place every query must pass through, or repeated in each handler?',
    'What does a "not yours" answer reveal compared with "not found"?',
    'Which other routes take an id from the URL and do the same lookup?',
  ],
  takeaway: 'Authentication says who you are; **object-level authorization** says whether this row is yours. Put it in the query (`AND tenant_id = $2`, tenant from the session), answer 404 for "not yours", and test it on every route.',
  lessons: ['l5-authz', 'b7-sec-owasp-api', 'b7-sec-authz-models', 'l5-authn-middleware'],
}
