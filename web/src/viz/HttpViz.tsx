/**
 * HttpViz — lifecycle of one HTTP request through a Go net/http server:
 * client → TCP connection → per-connection server goroutine → middleware chain
 * (onion: in, then out) → ServeMux (real Go 1.22+ matching rules) → handler →
 * optional DB query → response back out. Conceptual model of the flow; the
 * routing decisions and status codes match real ServeMux behavior.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { HttpVizProps } from '../types/viz.ts'
import { Legend, StepControls, VizFrame, useReducedMotion, useStepper } from './kit.tsx'
import { Button, Field, GoCode, ModelNote, PanelTitle, Segmented, Status, cx, inputCls, noLig } from './b/ui.tsx'
import { useFlip } from './c/flip.ts'
import { StepTransition, useStepDirection } from './motion.tsx'
import { findConflicts, parsePattern, route, type MuxResult, type Pattern } from './b/mux.ts'

const DEFAULT_ROUTES = ['GET /users/{id}', 'GET /users/me', 'POST /users', 'DELETE /users/{id}', 'GET /static/{path...}', 'GET /{$}']
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const
const SIM_ROWS: Record<string, string> = { '1': 'Ada', '2': 'Linus', '42': 'Grace' }

type NodeId = string // 'client' | 'conn' | 'server' | `mw:${i}` | 'mux' | 'handler' | 'db'
interface Step {
  node: NodeId
  dir: 'req' | 'res'
  title: string
  body: ReactNode
  code: string
  hl: number[]
  codeLabel: string
}
interface Resp {
  status: number
  headers: [string, string][]
  body: string
}
const STATUS_TEXT: Record<number, string> = {
  200: 'OK', 201: 'Created', 204: 'No Content', 307: 'Temporary Redirect', 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found', 405: 'Method Not Allowed', 500: 'Internal Server Error',
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
function resourceOf(p: Pattern) {
  const lits = p.segs.filter((s) => s.kind === 'lit' && s.s !== '') as { s: string }[]
  const wi = p.segs.findIndex((s) => s.kind !== 'lit')
  const before = wi > 0 ? p.segs[wi - 1] : undefined
  const plural = before?.kind === 'lit' && before.s ? before.s : lits[lits.length - 1]?.s ?? 'items'
  const singular = plural.endsWith('s') ? plural.slice(0, -1) : plural
  return { table: plural, Type: cap(singular.replace(/[^A-Za-z0-9]/g, '')) || 'Item', lits: lits.map((l) => l.s) }
}
function handlerName(p: Pattern) {
  const { Type, lits } = resourceOf(p)
  const wilds = p.segs.filter((s) => s.kind !== 'lit')
  const m = p.method || 'any'
  if (p.segs.length === 1 && p.segs[0].kind === 'lit' && p.segs[0].s === '') return 'home'
  if (wilds.some((s) => s.kind === 'multi')) return (p.method ? 'serve' : 'handle') + cap(lits.map(cap).join('') || 'Root')
  if (!wilds.length && m === 'GET' && lits.length > 1) return 'get' + lits.map((l) => cap(l.replace(/[^A-Za-z0-9]/g, ''))).join('')
  const verb = { GET: wilds.length ? 'get' : 'list', POST: 'create', PUT: 'update', PATCH: 'patch', DELETE: 'delete', HEAD: 'head', any: 'handle' }[m] ?? 'handle'
  return verb + Type + (verb === 'list' ? 's' : '')
}

function mwCode(name: string): { code: string; before: number[]; after: number[]; short?: number[] } {
  switch (name) {
    case 'logging':
      return {
        code: `func logging(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\tstart := time.Now()\n\t\tnext.ServeHTTP(w, r) // call the inner handler\n\t\tlog.Printf("%s %s %v", r.Method, r.URL.Path, time.Since(start))\n\t})\n}`,
        before: [3, 4],
        after: [5],
      }
    case 'auth':
      return {
        code: `func auth(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\tif r.Header.Get("Authorization") == "" {\n\t\t\thttp.Error(w, "unauthorized", http.StatusUnauthorized)\n\t\t\treturn // short-circuit: next is never called\n\t\t}\n\t\tnext.ServeHTTP(w, r)\n\t})\n}`,
        before: [3, 7],
        after: [7],
        short: [3, 4, 5],
      }
    case 'cors':
      return {
        code: `func cors(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\tw.Header().Set("Access-Control-Allow-Origin", "*")\n\t\tnext.ServeHTTP(w, r)\n\t})\n}`,
        before: [3, 4],
        after: [4],
      }
    case 'recover':
      return {
        code: `func recoverer(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\tdefer func() {\n\t\t\tif err := recover(); err != nil {\n\t\t\t\thttp.Error(w, "internal error", http.StatusInternalServerError)\n\t\t\t}\n\t\t}()\n\t\tnext.ServeHTTP(w, r)\n\t})\n}`,
        before: [3, 8],
        after: [3, 4],
      }
    case 'requestid':
      return {
        code: `func requestid(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\tid := newID()\n\t\tw.Header().Set("X-Request-Id", id)\n\t\tnext.ServeHTTP(w, r)\n\t})\n}`,
        before: [3, 4, 5],
        after: [5],
      }
    default:
      return {
        code: `func ${name}(next http.Handler) http.Handler {\n\treturn http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n\t\t// before: runs on the way in\n\t\tnext.ServeHTTP(w, r)\n\t\t// after: runs on the way out\n\t})\n}`,
        before: [3, 4],
        after: [5],
      }
  }
}
const mwFn = (n: string) => (n === 'recover' ? 'recoverer' : n)

// ---------------------------------------------------------------------------
// auth: 'identify' — the authenticate / requireUser pair (identification split
// from enforcement). Code is the l5-authn-middleware lesson's real code.
// ---------------------------------------------------------------------------
type Cred = 'none' | 'valid' | 'invalid'
const CRED_HEADER: Record<Cred, string | null> = { none: null, valid: 'Bearer s-ada', invalid: 'Bearer expired' }
const isAuthMw = (n: string) => n === 'auth' || n === 'authenticate'
const AUTHENTICATE_CODE = `func authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, found := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !found {
			next.ServeHTTP(w, r) // anonymous
			return
		}
		u, ok := sessions[token]
		if !ok {
			http.Error(w, errBadCredentials.Error(), http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey{}, u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// sessions stands in for a session store or token verifier.
var sessions = map[string]*User{"s-ada": {1, "Ada"}}
var errBadCredentials = errors.New("invalid credentials")`
const AUTHENTICATE_HL: Record<Cred, { in: number[]; out: number[] }> = {
  none: { in: [3, 4, 5], out: [5, 6] },
  invalid: { in: [3, 8, 9, 10, 11], out: [] },
  valid: { in: [3, 8, 13, 14], out: [14] },
}
const REQUIRE_USER_CODE = `func requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFrom(r.Context()); !ok {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "login required", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func UserFrom(ctx context.Context) (*User, bool) {
	u, ok := ctx.Value(userCtxKey{}).(*User)
	return u, ok && u != nil
}`

const identifyHandlerName = (p: Pattern) => 'handle' + (resourceOf(p).lits.map((l) => cap(l.replace(/[^A-Za-z0-9]/g, ''))).join('') || 'Home')

/** Handler for 'identify' mode: personalizes public routes, assumes a user on protected ones. */
function planIdentifyHandler(p: Pattern, isProtected: boolean, user: boolean, head: boolean): HandlerPlan {
  const name = identifyHandlerName(p)
  const textResp = (s: string): Resp => ({ status: 200, headers: [['Content-Type', 'text/plain; charset=utf-8']], body: head ? '' : s })
  const sniff = 'No Content-Type was set, so net/http sniffs the body and sends text/plain; charset=utf-8.'
  if (isProtected) {
    const code = [
      `func ${name}(w http.ResponseWriter, r *http.Request) {`,
      `	u, _ := UserFrom(r.Context()) // requireUser guarantees a user`,
      `	fmt.Fprintf(w, "you are #%d %s", u.ID, u.Name)`,
      '}',
    ].join('\n')
    return { code, readLines: [2], dbLines: [], writeLines: [3], resp: textResp('you are #1 Ada'), bodyNote: `Writes "you are #1 Ada". ${sniff}` }
  }
  const { lits } = resourceOf(p)
  const what = lits.join('/') || 'home'
  const code = [
    `func ${name}(w http.ResponseWriter, r *http.Request) {`,
    `	if u, ok := UserFrom(r.Context()); ok {`,
    `		fmt.Fprintf(w, "${what} for %s", u.Name)`,
    `		return`,
    `	}`,
    `	fmt.Fprint(w, "${what} for guests")`,
    '}',
  ].join('\n')
  return user
    ? { code, readLines: [2], dbLines: [], writeLines: [3, 4], resp: textResp(`${what} for Ada`), bodyNote: `A user is in the context, so the response is personalized: "${what} for Ada". ${sniff}` }
    : { code, readLines: [2], dbLines: [], writeLines: [6], resp: textResp(`${what} for guests`), bodyNote: `No user in the context: the public route still works and answers "${what} for guests". ${sniff}` }
}

interface HandlerPlan {
  code: string
  readLines: number[]
  dbLines: number[]
  writeLines: number[]
  resp: Resp
  bodyNote: string
  db?: { sql: string; args: string; result: string; ok: boolean }
}

function planHandler(p: Pattern, values: Record<string, string>, method: string, body: string, withDB: boolean): HandlerPlan {
  const { table, Type } = resourceOf(p)
  const name = handlerName(p)
  const wilds = p.segs.filter((s) => s.kind !== 'lit' && (s as { name: string | null }).name) as { name: string; kind: string }[]
  const multi = wilds.find((w) => w.kind === 'multi')
  const single = wilds.find((w) => w.kind === 'wild')
  const m = p.method || method
  const json = (o: unknown) => JSON.stringify(o) + '\n'
  const jsonResp = (status: number, o: unknown, extra: [string, string][] = []): Resp => ({ status, headers: [['Content-Type', 'application/json'], ...extra], body: m === 'HEAD' || method === 'HEAD' ? '' : json(o) })
  const textResp = (status: number, s: string): Resp => ({ status, headers: [['Content-Type', 'text/plain; charset=utf-8']], body: method === 'HEAD' ? '' : s })
  const err = (status: number, msg: string): Resp => ({ status, headers: [['Content-Type', 'text/plain; charset=utf-8'], ['X-Content-Type-Options', 'nosniff']], body: msg + '\n' })

  // Generic handlers: no method in pattern, or a {rest...} wildcard, or no DB.
  const { lits } = resourceOf(p)
  const isCollectionGet = !wilds.length && lits.length === 1
  if (!p.method || multi || (!withDB && !['POST', 'PUT', 'PATCH'].includes(m)) || (m === 'GET' && !single && !isCollectionGet)) {
    const lines = [`func ${name}(w http.ResponseWriter, r *http.Request) {`]
    const read: number[] = []
    for (const w of wilds) {
      lines.push(`\t${w.name} := r.PathValue("${w.name}")`)
      read.push(lines.length)
    }
    lines.push(`\tfmt.Fprintf(w, "%s matched %q\\n", r.Method, r.Pattern)`)
    const write = [lines.length]
    for (const w of wilds) {
      lines.push(`\tfmt.Fprintf(w, "${w.name}=%q\\n", ${w.name})`)
      write.push(lines.length)
    }
    lines.push('}')
    const txt = `${method} matched "${p.raw}"\n` + wilds.map((w) => `${w.name}="${values[w.name] ?? ''}"\n`).join('')
    return { code: lines.join('\n'), readLines: read, dbLines: [], writeLines: write, resp: textResp(200, txt), bodyNote: 'No Content-Type was set, so net/http sniffs the first bytes and sends text/plain; charset=utf-8.' }
  }

  if (m === 'POST' || m === 'PUT' || m === 'PATCH') {
    let parsed: Record<string, unknown> | null = null
    try {
      const v = JSON.parse(body)
      if (v && typeof v === 'object' && !Array.isArray(v)) parsed = v as Record<string, unknown>
    } catch {
      parsed = null
    }
    const id = single ? values[single.name] : undefined
    const lines = [
      `func ${name}(w http.ResponseWriter, r *http.Request) {`,
      ...(single ? [`\t${single.name} := r.PathValue("${single.name}")`] : []),
      `\tvar in ${Type}`,
      `\tif err := json.NewDecoder(r.Body).Decode(&in); err != nil {`,
      `\t\thttp.Error(w, "invalid JSON", http.StatusBadRequest)`,
      `\t\treturn`,
      `\t}`,
    ]
    const decodeAt = single ? 4 : 3
    if (!parsed) {
      lines.push('\t// …', '}')
      return { code: lines.join('\n'), readLines: [decodeAt, decodeAt + 1, decodeAt + 2], dbLines: [], writeLines: [decodeAt + 1, decodeAt + 2], resp: err(400, 'invalid JSON'), bodyNote: 'The body is not a JSON object, so decoding fails and the handler returns 400 before touching the database.' }
    }
    if (!withDB) {
      lines.push(`\tw.Header().Set("Content-Type", "application/json")`, `\tw.WriteHeader(http.Status${m === 'POST' ? 'Created' : 'OK'})`, `\tjson.NewEncoder(w).Encode(in)`, '}')
      const n = lines.length
      return { code: lines.join('\n'), readLines: [decodeAt], dbLines: [], writeLines: [n - 3, n - 2, n - 1], resp: jsonResp(m === 'POST' ? 201 : 200, parsed), bodyNote: 'Decoded the JSON body and echoed it back.' }
    }
    if (m === 'POST') {
      lines.push(
        `\terr := db.QueryRowContext(r.Context(),`,
        `\t\t"INSERT INTO ${table} (name) VALUES ($1) RETURNING id", in.Name).Scan(&in.ID)`,
        `\tif err != nil { http.Error(w, "db error", 500); return }`,
        `\tw.Header().Set("Content-Type", "application/json")`,
        `\tw.Header().Set("Location", fmt.Sprintf("/${table}/%d", in.ID))`,
        `\tw.WriteHeader(http.StatusCreated)`,
        `\tjson.NewEncoder(w).Encode(in)`,
        '}',
      )
      const s = decodeAt + 4
      const out = { ...parsed, id: 43 }
      return {
        code: lines.join('\n'), readLines: [decodeAt], dbLines: [s, s + 1], writeLines: [s + 3, s + 4, s + 5, s + 6],
        resp: jsonResp(201, out, [['Location', `/${table}/43`]]),
        bodyNote: '201 Created with a Location header pointing at the new resource.',
        db: { sql: `INSERT INTO ${table} (name) VALUES ($1) RETURNING id`, args: JSON.stringify(parsed.name ?? null), result: '1 row: id = 43', ok: true },
      }
    }
    const found = id !== undefined && id in SIM_ROWS
    lines.push(
      `\tres, err := db.ExecContext(r.Context(),`,
      `\t\t"UPDATE ${table} SET name = $1 WHERE id = $2", in.Name, ${single?.name ?? 'id'})`,
      `\tif err != nil { http.Error(w, "db error", 500); return }`,
      `\tif n, _ := res.RowsAffected(); n == 0 {`,
      `\t\thttp.Error(w, "not found", http.StatusNotFound)`,
      `\t\treturn`,
      `\t}`,
      `\tw.Header().Set("Content-Type", "application/json")`,
      `\tjson.NewEncoder(w).Encode(in)`,
      '}',
    )
    const s = decodeAt + 4
    return {
      code: lines.join('\n'), readLines: single ? [2, decodeAt] : [decodeAt], dbLines: [s, s + 1], writeLines: found ? [s + 7, s + 8] : [s + 3, s + 4, s + 5],
      resp: found ? jsonResp(200, { ...parsed, id: Number(id) }) : err(404, 'not found'),
      bodyNote: found ? 'Row updated.' : 'No row has that id (RowsAffected == 0), so the handler returns 404.',
      db: { sql: `UPDATE ${table} SET name = $1 WHERE id = $2`, args: `${JSON.stringify(parsed.name ?? null)}, "${id}"`, result: found ? '1 row affected' : '0 rows affected', ok: found },
    }
  }

  if (m === 'DELETE' && single) {
    const id = values[single.name]
    const found = id in SIM_ROWS
    const code = [
      `func ${name}(w http.ResponseWriter, r *http.Request) {`,
      `\t${single.name} := r.PathValue("${single.name}")`,
      `\tres, err := db.ExecContext(r.Context(), "DELETE FROM ${table} WHERE id = $1", ${single.name})`,
      `\tif err != nil { http.Error(w, "db error", 500); return }`,
      `\tif n, _ := res.RowsAffected(); n == 0 {`,
      `\t\thttp.Error(w, "not found", http.StatusNotFound)`,
      `\t\treturn`,
      `\t}`,
      `\tw.WriteHeader(http.StatusNoContent)`,
      '}',
    ].join('\n')
    return {
      code, readLines: [2], dbLines: [3], writeLines: found ? [9] : [5, 6, 7],
      resp: found ? { status: 204, headers: [], body: '' } : err(404, 'not found'),
      bodyNote: found ? '204 No Content: success with an empty body.' : 'Nothing was deleted, so 404.',
      db: { sql: `DELETE FROM ${table} WHERE id = $1`, args: `"${id}"`, result: found ? '1 row affected' : '0 rows affected', ok: found },
    }
  }

  if (single) {
    const id = values[single.name]
    const found = id in SIM_ROWS
    const code = [
      `func ${name}(w http.ResponseWriter, r *http.Request) {`,
      `\t${single.name} := r.PathValue("${single.name}")`,
      `\tvar u ${Type}`,
      `\terr := db.QueryRowContext(r.Context(),`,
      `\t\t"SELECT id, name FROM ${table} WHERE id = $1", ${single.name}).Scan(&u.ID, &u.Name)`,
      `\tif errors.Is(err, sql.ErrNoRows) {`,
      `\t\thttp.Error(w, "not found", http.StatusNotFound)`,
      `\t\treturn`,
      `\t} else if err != nil {`,
      `\t\thttp.Error(w, "db error", http.StatusInternalServerError)`,
      `\t\treturn`,
      `\t}`,
      `\tw.Header().Set("Content-Type", "application/json")`,
      `\tjson.NewEncoder(w).Encode(u)`,
      '}',
    ].join('\n')
    return {
      code, readLines: [2], dbLines: [4, 5], writeLines: found ? [13, 14] : [6, 7, 8],
      resp: found ? jsonResp(200, { id: Number(id), name: SIM_ROWS[id] }) : err(404, 'not found'),
      bodyNote: found ? 'Row found and encoded as JSON.' : 'Scan returned sql.ErrNoRows, mapped to 404 Not Found.',
      db: { sql: `SELECT id, name FROM ${table} WHERE id = $1`, args: `"${id}"`, result: found ? `1 row: (${id}, "${SIM_ROWS[id]}")` : 'sql.ErrNoRows', ok: found },
    }
  }

  // List
  const code = [
    `func ${name}(w http.ResponseWriter, r *http.Request) {`,
    `\trows, err := db.QueryContext(r.Context(), "SELECT id, name FROM ${table}")`,
    `\tif err != nil { http.Error(w, "db error", 500); return }`,
    `\tdefer rows.Close() // returns the connection to the pool`,
    `\tvar out []${Type}`,
    `\tfor rows.Next() {`,
    `\t\tvar u ${Type}`,
    `\t\trows.Scan(&u.ID, &u.Name)`,
    `\t\tout = append(out, u)`,
    `\t}`,
    `\tw.Header().Set("Content-Type", "application/json")`,
    `\tjson.NewEncoder(w).Encode(out)`,
    '}',
  ].join('\n')
  const all = Object.entries(SIM_ROWS).map(([id, n]) => ({ id: Number(id), name: n }))
  return {
    code, readLines: [], dbLines: [2, 3, 4], writeLines: [11, 12],
    resp: jsonResp(200, all),
    bodyNote: 'All rows encoded as a JSON array.',
    db: { sql: `SELECT id, name FROM ${table}`, args: '', result: `${all.length} rows`, ok: true },
  }
}

function respText(r: Resp, head: boolean) {
  const len = new TextEncoder().encode(r.body).length
  const hs = [...r.headers]
  if (r.status !== 204) hs.push(['Content-Length', String(len)])
  hs.push(['Date', 'Wed, 23 Dec 2026 10:00:00 GMT'])
  return `HTTP/1.1 ${r.status} ${STATUS_TEXT[r.status] ?? ''}\n${hs.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${head ? '' : r.body}`
}

export default function HttpViz({ routes = DEFAULT_ROUTES, middleware = ['logging', 'auth'], withDB: withDBProp = true, auth = 'header', protected: protectedRoutes = [] }: HttpVizProps) {
  const identify = auth === 'identify'
  // The identify mode has its own handlers and never queries the (simulated) DB.
  const withDB = withDBProp && !identify
  const fnName = (n: string) => (identify && isAuthMw(n) ? 'authenticate' : mwFn(n))
  const mwLabel = (n: string) => (identify && isAuthMw(n) ? 'authenticate' : n)
  const isProt = (p: Pattern) => identify && protectedRoutes.includes(p.raw)
  const hName = (p: Pattern) => (identify ? identifyHandlerName(p) : handlerName(p))
  const reduced = useReducedMotion()
  const parsed = useMemo(() => routes.map((r) => parsePattern(r)), [routes])
  const patterns = parsed.filter((p): p is Pattern => !('error' in p))
  const parseErrors = parsed.filter((p): p is { error: string } => 'error' in p)
  const conflicts = useMemo(() => findConflicts(patterns), [patterns])

  const firstGet = patterns.find((p) => p.method === 'GET' && p.segs.some((s) => s.kind === 'wild'))
  const [method, setMethod] = useState<string>('GET')
  const firstPath = identify ? patterns.find((p) => p.method === 'GET' || !p.method) : firstGet
  const [path, setPath] = useState(() => (firstPath ? '/' + firstPath.segs.map((s) => (s.kind === 'lit' ? s.s : s.kind === 'wild' ? '42' : '')).join('/') : '/'))
  const [authz, setAuthz] = useState(true)
  const [cred, setCred] = useState<Cred>('valid')
  const authed = identify && cred === 'valid' && middleware.some(isAuthMw)
  const credHeader = identify ? CRED_HEADER[cred] : authz ? 'Bearer s3cr3t' : null
  const [reuse, setReuse] = useState(false)
  const [body, setBody] = useState('{"name":"Ada"}')
  const [sent, setSent] = useState<{ steps: Step[]; mux: MuxResult | null; reqText: string; respText: string; reached: Set<NodeId>; status: number } | null>(null)

  const hasBody = ['POST', 'PUT', 'PATCH'].includes(method)
  const normPath = (() => {
    let p = path.trim().split('?')[0].split('#')[0]
    if (!p.startsWith('/')) p = '/' + p
    return p
  })()

  function buildSetup(hlLines: (lines: string[]) => number[] = () => []) {
    const lines = ['mux := http.NewServeMux()', ...patterns.map((p) => (isProt(p) ? `mux.Handle("${p.raw}", requireUser(http.HandlerFunc(${hName(p)})))` : `mux.HandleFunc("${p.raw}", ${hName(p)})`)), '', `handler := ${middleware.map((m) => fnName(m) + '(').join('')}mux${')'.repeat(middleware.length)}`, 'srv := &http.Server{Addr: ":8080", Handler: handler}', 'log.Fatal(srv.ListenAndServe())']
    return { code: lines.join('\n'), hl: hlLines(lines) }
  }

  function send() {
    const reqHeaders: [string, string][] = [['Host', 'localhost:8080']]
    if (credHeader) reqHeaders.push(['Authorization', credHeader])
    if (hasBody) reqHeaders.push(['Content-Type', 'application/json'], ['Content-Length', String(new TextEncoder().encode(body).length)])
    const reqText = `${method} ${normPath} HTTP/1.1\n${reqHeaders.map(([k, v]) => `${k}: ${v}`).join('\n')}\n${hasBody ? '\n' + body : ''}`

    const steps: Step[] = []
    const reached = new Set<NodeId>(['client', 'conn', 'server'])
    const setup = buildSetup()
    const clientCode = `${hasBody ? `body := strings.NewReader(\`${body}\`)\n` : ''}req, _ := http.NewRequest("${method}", "http://localhost:8080${normPath}", ${hasBody ? 'body' : 'nil'})\n${credHeader ? `req.Header.Set("Authorization", "${credHeader}")\n` : ''}${hasBody ? 'req.Header.Set("Content-Type", "application/json")\n' : ''}resp, err := http.DefaultClient.Do(req)\nif err != nil { log.Fatal(err) }\ndefer resp.Body.Close()`
    const clientLines = clientCode.split('\n').length
    steps.push({ node: 'client', dir: 'req', title: 'Client sends the request', body: <pre className="whitespace-pre-wrap break-all font-mono text-xs text-ink">{reqText}</pre>, code: clientCode, hl: [clientLines - 2], codeLabel: 'client' })
    steps.push({
      node: 'conn', dir: 'req',
      title: reuse ? 'Reuse a keep-alive connection' : 'Open a TCP connection',
      body: reuse
        ? 'The client’s http.Transport keeps idle connections in a pool. This request reuses one, so there is no TCP (or TLS) handshake. HTTP/1.1 connections are keep-alive by default.'
        : 'No idle connection to localhost:8080, so the Transport dials TCP (SYN, SYN-ACK, ACK; plus a TLS handshake for https). After the response the connection stays open (keep-alive) for the next request.',
      code: clientCode, hl: [clientLines - 2], codeLabel: 'client',
    })
    steps.push({
      node: 'server', dir: 'req', title: 'Server goroutine for this connection',
      body: (
        <>
          <code className="font-mono">srv.ListenAndServe</code> accepts connections in a loop and starts <b>one goroutine per connection</b>. That goroutine reads the request bytes into an <code className="font-mono">*http.Request</code> (with <code className="font-mono">r.Context()</code>, cancelled if the client goes away) and calls <code className="font-mono">handler.ServeHTTP(w, r)</code>. Requests on one HTTP/1.1 connection are served one after another; other connections run in parallel.
        </>
      ),
      code: setup.code, hl: [setup.code.split('\n').length - 2, setup.code.split('\n').length], codeLabel: 'main.go',
    })

    let resp: Resp | null = null
    let deepest = -1 // index of innermost middleware reached
    let mux: MuxResult | null = null
    const extraHeaders: [string, string][] = []
    let shortAt = -1 // middleware index that short-circuited
    for (let i = 0; i < middleware.length; i++) {
      const name = middleware[i]
      const mc = mwCode(name)
      const id = `mw:${i}`
      reached.add(id)
      deepest = i
      if (identify && isAuthMw(name)) {
        const hl = AUTHENTICATE_HL[cred]
        const label = 'middleware: authenticate'
        if (cred === 'invalid') {
          steps.push({ node: id, dir: 'req', title: 'authenticate: invalid credentials → 401', body: <>The header has the <code className="font-mono">Bearer </code> prefix, so <code className="font-mono">found</code> is true, but <code className="font-mono">sessions["expired"]</code> has no entry. Credentials that are <b>present but invalid</b> are rejected right here, even on a public route: <code className="font-mono">http.Error</code> writes 401 <code className="font-mono">invalid credentials</code> and returns without calling <code className="font-mono">next</code>. The mux and handler never run.</>, code: AUTHENTICATE_CODE, hl: hl.in, codeLabel: label })
          resp = { status: 401, headers: [['Content-Type', 'text/plain; charset=utf-8'], ['X-Content-Type-Options', 'nosniff']], body: 'invalid credentials\n' }
          shortAt = i
          break
        }
        steps.push(
          cred === 'none'
            ? { node: id, dir: 'req', title: 'authenticate: no credentials → continue anonymously', body: <>No <code className="font-mono">Authorization</code> header, so <code className="font-mono">strings.CutPrefix</code> reports <code className="font-mono">found == false</code>. Identification is optional: <code className="font-mono">authenticate</code> calls <code className="font-mono">next.ServeHTTP(w, r)</code> with the request unchanged. The caller is <b>anonymous</b>; whether that is allowed is decided later, per route.</>, code: AUTHENTICATE_CODE, hl: hl.in, codeLabel: label }
            : { node: id, dir: 'req', title: 'authenticate: valid token → user in the context', body: <><code className="font-mono">sessions["s-ada"]</code> finds Ada. <code className="font-mono">context.WithValue</code> derives a new context carrying the user under the unexported <code className="font-mono">userCtxKey{'{}'}</code>, and <code className="font-mono">r.WithContext(ctx)</code> makes a shallow copy of the request with that context. <code className="font-mono">next</code> gets the copy; the original <code className="font-mono">r</code> is unchanged.</>, code: AUTHENTICATE_CODE, hl: hl.in, codeLabel: label },
        )
        continue
      }
      if (name === 'auth' && !identify && !authz) {
        shortAt = i
        steps.push({ node: id, dir: 'req', title: `${name}: no Authorization header → 401`, body: 'The auth middleware writes 401 Unauthorized and returns without calling next.ServeHTTP. The mux and handler never run — this is a short-circuit.', code: mc.code, hl: mc.short ?? [], codeLabel: `middleware: ${name}` })
        resp = { status: 401, headers: [['Content-Type', 'text/plain; charset=utf-8'], ['X-Content-Type-Options', 'nosniff']], body: 'unauthorized\n' }
        break
      }
      if (name === 'cors') extraHeaders.push(['Access-Control-Allow-Origin', '*'])
      if (name === 'requestid') extraHeaders.push(['X-Request-Id', '7f3a9c'])
      steps.push({
        node: id, dir: 'req', title: `${name} (in)`,
        body: name === 'logging' ? 'Records the start time, then calls next.ServeHTTP — the next layer of the onion.' : name === 'auth' ? 'Authorization header is present, so auth calls next.ServeHTTP.' : name === 'cors' ? 'Sets a CORS response header, then calls next.' : name === 'requestid' ? 'Tags the response with a request ID header, then calls next.' : name === 'recover' ? 'Defers a recover() so a panic below becomes a 500, then calls next.' : `Runs its "before" code, then calls next.ServeHTTP.`,
        code: mc.code, hl: mc.before, codeLabel: `middleware: ${name}`,
      })
    }

    if (!resp) {
      reached.add('mux')
      mux = route(patterns, method, normPath)
      const regLine = (p: Pattern) => 2 + patterns.indexOf(p)
      if (mux.kind === 'match') {
        const best = mux.p
        steps.push({ node: 'mux', dir: 'req', title: `ServeMux matched "${best.raw}"`, body: <MuxTable res={mux} />, code: setup.code, hl: [regLine(best)], codeLabel: 'main.go' })
        reached.add('handler')
        const user = authed
        if (isProt(best)) {
          if (!user) {
            steps.push({
              node: 'handler', dir: 'res', title: 'requireUser: no user → 401 login required',
              body: <><code className="font-mono">"{best.raw}"</code> is wrapped in <code className="font-mono">requireUser</code>, which runs before the handler body. <code className="font-mono">UserFrom(r.Context())</code> finds no user (the caller is anonymous), so it sets <code className="font-mono">WWW-Authenticate: Bearer</code> (sent as <code className="font-mono">Www-Authenticate</code>, Go's canonical form) and calls <code className="font-mono">http.Error</code> with 401. The handler body never runs.</>,
              code: REQUIRE_USER_CODE, hl: [3, 4, 5, 6], codeLabel: 'requireUser',
            })
            resp = { status: 401, headers: [['Content-Type', 'text/plain; charset=utf-8'], ['Www-Authenticate', 'Bearer'], ['X-Content-Type-Options', 'nosniff']], body: 'login required\n' }
          } else {
            steps.push({ node: 'handler', dir: 'req', title: 'requireUser: user present → pass through', body: <><code className="font-mono">"{best.raw}"</code> is wrapped in <code className="font-mono">requireUser</code>. <code className="font-mono">UserFrom(r.Context())</code> finds Ada, so it calls <code className="font-mono">next.ServeHTTP(w, r)</code>: enforcement only looks at the context and never parses credentials itself.</>, code: REQUIRE_USER_CODE, hl: [3, 8], codeLabel: 'requireUser' })
          }
        }
      }
      if (mux.kind === 'match' && !resp) {
        const best = mux.p
        const user = authed
        const plan = identify ? planIdentifyHandler(best, isProt(best), user, method === 'HEAD') : planHandler(best, mux.values, method, body, withDB)
        const pv = Object.entries(mux.values)
        if (identify) {
          steps.push({
            node: 'handler', dir: 'req', title: `${hName(best)} runs`,
            body: <><code className="font-mono">UserFrom(r.Context())</code> → {user ? <><b>Ada</b> (<code className="font-mono">*User{'{'}1, "Ada"{'}'}</code>, put there by <code className="font-mono">authenticate</code>)</> : <><b>anonymous</b> (<code className="font-mono">ok == false</code>): a guest</>}. The handler reads the user through the typed accessor and never touches headers or cookies.</>,
            code: plan.code, hl: plan.readLines, codeLabel: 'handler',
          })
        } else steps.push({
          node: 'handler', dir: 'req', title: `${handlerName(best)} runs`,
          body: pv.length ? (
            <>
              Wildcard values from the matched pattern: {pv.map(([k, v]) => <code key={k} className="mr-2 font-mono">r.PathValue("{k}") == "{v}"</code>)}
            </>
          ) : 'The handler starts. No path wildcards in this pattern.',
          code: plan.code, hl: plan.readLines.length ? plan.readLines : [1], codeLabel: 'handler',
        })
        if (plan.db) {
          reached.add('db')
          steps.push({
            node: 'db', dir: 'req', title: 'Database query (simulated)',
            body: (
              <div className="space-y-1 font-mono text-xs">
                <div className="text-ink">{plan.db.sql}</div>
                {plan.db.args && <div className="text-ink-3">args: {plan.db.args}</div>}
                <div className={plan.db.ok ? 'text-ok' : 'text-warn'}>→ {plan.db.result}</div>
                <div className="font-sans text-ink-2">The query borrows a pooled connection from *sql.DB and passes r.Context(), so it is cancelled if the client disconnects. Simulated table has ids 1, 2, 42.</div>
              </div>
            ),
            code: plan.code, hl: plan.dbLines, codeLabel: 'handler',
          })
        }
        steps.push({ node: 'handler', dir: 'res', title: `Handler writes ${plan.resp.status} ${STATUS_TEXT[plan.resp.status] ?? ''}`, body: plan.bodyNote, code: plan.code, hl: plan.writeLines, codeLabel: 'handler' })
        resp = plan.resp
      } else if (mux.kind !== 'match') {
        const text =
          mux.kind === '404'
            ? 'No pattern matches this path for any method, so ServeMux replies 404 page not found.'
            : mux.kind === '405'
              ? `Some patterns match the path, but not the method ${method}. ServeMux replies 405 and lists the allowed methods in the Allow header.`
              : `ServeMux redirects to the canonical path ${mux.location} (trailing-slash subtree or path cleaning). The client follows the redirect with a new request.`
        steps.push({ node: 'mux', dir: 'res', title: mux.kind === 'redirect' ? `ServeMux: redirect to ${mux.location}` : `ServeMux: ${mux.kind === '404' ? '404 Not Found' : '405 Method Not Allowed'}`, body: <><MuxTable res={mux} /><p className="mt-2">{text}</p></>, code: setup.code, hl: patterns.map(regLine), codeLabel: 'main.go' })
        resp =
          mux.kind === '404'
            ? { status: 404, headers: [['Content-Type', 'text/plain; charset=utf-8'], ['X-Content-Type-Options', 'nosniff']], body: '404 page not found\n' }
            : mux.kind === '405'
              ? { status: 405, headers: [['Allow', mux.allow.join(', ')], ['Content-Type', 'text/plain; charset=utf-8'], ['X-Content-Type-Options', 'nosniff']], body: 'Method Not Allowed\n' }
              : { status: 307, headers: [['Content-Type', 'text/html; charset=utf-8'], ['Location', mux.location]], body: `<a href="${mux.location}">Temporary Redirect</a>.\n\n` }
      }
    }

    // Unwind the onion: middleware "after" code, innermost first.
    for (let i = deepest; i >= 0; i--) {
      const name = middleware[i]
      const mc = mwCode(name)
      if (i === shortAt) continue
      if (identify && isAuthMw(name)) {
        steps.push({ node: `mw:${i}`, dir: 'res', title: 'authenticate (out)', body: cred === 'none' ? 'next.ServeHTTP returned and authenticate returns too: it has no "after" work.' : 'next.ServeHTTP(w, r.WithContext(ctx)) returned. The derived context is simply dropped; nothing needs cleaning up.', code: AUTHENTICATE_CODE, hl: AUTHENTICATE_HL[cred].out, codeLabel: 'middleware: authenticate' })
        continue
      }
      steps.push({
        node: `mw:${i}`, dir: 'res', title: `${name} (out)`,
        body: name === 'logging' ? `next.ServeHTTP returned; logs "${method} ${normPath} 1.2ms". Outer middleware runs its "after" code last.` : `next.ServeHTTP returned; ${name} has no "after" work here and returns to the layer outside it.`,
        code: mc.code, hl: mc.after, codeLabel: `middleware: ${name}`,
      })
    }
    if (!resp) return // unreachable: every path above sets a response
    const finalResp: Resp = { ...resp, headers: [...extraHeaders, ...resp.headers] }
    const rText = respText(finalResp, method === 'HEAD')
    steps.push({ node: 'server', dir: 'res', title: 'Server flushes the response', body: 'ServeHTTP returned, so the connection goroutine finishes the response (status line, headers, body) on the wire, then waits for the next request on this keep-alive connection.', code: setup.code, hl: [setup.code.split('\n').length - 2], codeLabel: 'main.go' })
    steps.push({
      node: 'client', dir: 'res', title: `Client receives ${finalResp.status} ${STATUS_TEXT[finalResp.status] ?? ''}`,
      body: <pre className="whitespace-pre-wrap break-all font-mono text-xs text-ink">{rText}</pre>,
      code: clientCode + `\nfmt.Println(resp.Status) // "${finalResp.status} ${STATUS_TEXT[finalResp.status] ?? ''}"`, hl: [clientLines + 1], codeLabel: 'client',
    })
    setSent({ steps, mux, reqText, respText: rText, reached, status: finalResp.status })
  }

  const steps = sent?.steps ?? []
  const s = useStepper(steps.length, 1500)
  const cur = steps[Math.min(s.index, steps.length - 1)]

  const doSend = () => {
    send()
    s.setIndex(0)
    s.setPlaying(!reduced)
  }

  const bctx: BoxCtx = { cur, sent, steps, index: s.index }
  // The ✉ request/response pill glides from box to box as the request moves through the stack.
  const diagramRef = useRef<HTMLDivElement>(null)
  useFlip(diagramRef, cur)
  const dir = useStepDirection(s.index)

  // Nested onion: server ⊃ mw0 ⊃ mw1 ⊃ … ⊃ (mux + handler)
  const core = (
    <div className="grid gap-2 sm:grid-cols-2">
      <NodeBox ctx={bctx} id="mux" label="ServeMux" sub="method + path → pattern" entity="bg-e-func" />
      <NodeBox ctx={bctx} id="handler" label="handler" sub={identify && protectedRoutes.length ? 'func(w, r) · requireUser on protected routes' : 'func(w, r)'} entity="bg-e-func" />
    </div>
  )
  const onion = middleware.reduceRight<ReactNode>(
    (inner, name, i) => (
      <NodeBox ctx={bctx} key={i} id={`mw:${i}`} label={`middleware: ${mwLabel(name)}`} sub={i === 0 ? 'outermost: first in, last out' : undefined} entity="bg-e-func" className="bg-surface-2/40">
        {inner}
      </NodeBox>
    ),
    core,
  )

  return (
    <VizFrame title="Life of an HTTP request in a Go server" fidelity="model" fidelityNote="The flow is a conceptual model; ServeMux routing (Go 1.22+ patterns, precedence, 404/405/redirect) and status codes follow real net/http behavior. The database is simulated.">
      <div className="space-y-4" style={noLig}>
        {(parseErrors.length > 0 || conflicts.length > 0) && (
          <Status kind="err">
            {parseErrors.map((e) => <div key={e.error}>{e.error}</div>)}
            {conflicts.map(([a, b]) => (
              <div key={a.raw + b.raw} className="font-mono text-xs">
                panic: pattern "{a.raw}" conflicts with pattern "{b.raw}" — both match some requests but neither is more specific (registration panics in real Go).
              </div>
            ))}
          </Status>
        )}

        {/* Request builder */}
        <form className="space-y-3 rounded-lg border border-line bg-surface-2/40 p-3" onSubmit={(e) => { e.preventDefault(); doSend() }}>
          <PanelTitle>Build a request</PanelTitle>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="method">
              {(id) => (
                <select id={id} value={method} onChange={(e) => setMethod(e.target.value)} className={cx(inputCls, 'w-28')}>
                  {METHODS.map((m) => <option key={m}>{m}</option>)}
                </select>
              )}
            </Field>
            <Field label="path">{(id) => <input id={id} value={path} onChange={(e) => setPath(e.target.value)} className={cx(inputCls, 'w-56 max-w-full')} spellCheck={false} />}</Field>
            <Button type="submit" variant="primary">Send ▶</Button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-ink-2">
            {identify ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span aria-hidden>credentials</span>
                <Segmented<Cred>
                  label="Credentials sent in the Authorization header"
                  value={cred}
                  onChange={setCred}
                  options={[
                    { value: 'none', label: 'none', title: 'No Authorization header' },
                    { value: 'valid', label: <span className="font-mono text-xs">Bearer s-ada ✓ valid</span>, title: 'A token that is in the session store' },
                    { value: 'invalid', label: <span className="font-mono text-xs">Bearer expired ✕ invalid</span>, title: 'A token the session store does not know' },
                  ]}
                />
              </div>
            ) : (
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={authz} onChange={(e) => setAuthz(e.target.checked)} className="accent-[var(--accent)]" /> <span className="font-mono text-xs">Authorization: Bearer s3cr3t</span></label>
            )}
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={reuse} onChange={(e) => setReuse(e.target.checked)} className="accent-[var(--accent)]" /> reuse keep-alive connection</label>
          </div>
          {hasBody && (
            <Field label="JSON body (Content-Type: application/json)">
              {(id) => <textarea id={id} rows={2} value={body} onChange={(e) => setBody(e.target.value)} className={cx(inputCls, 'w-full resize-y')} spellCheck={false} />}
            </Field>
          )}
          <div className="flex flex-wrap gap-1.5 text-xs text-ink-3">
            <span>Registered:</span>
            {patterns.map((p) => (
              <button
                key={p.raw}
                type="button"
                className="rounded border border-line bg-surface px-1.5 font-mono text-ink-2 hover:text-ink"
                title="Use this pattern as the request"
                onClick={() => {
                  setMethod(p.method || 'GET')
                  setPath('/' + p.segs.map((sg) => (sg.kind === 'lit' ? sg.s : sg.kind === 'wild' ? '42' : sg.name ? 'css/site.css' : '')).join('/'))
                }}
              >
                {p.raw}
                {isProt(p) && <span className="ml-1 text-ink-3">(requireUser)</span>}
              </button>
            ))}
          </div>
        </form>

        {!sent ? (
          identify ? (
            <p className="text-sm text-ink-3">Press <b>Send</b> to animate the request. Try each credential on a public route and on a {protectedRoutes.length ? <>protected one (<span className="font-mono">{protectedRoutes.join(', ')}</span>)</> : 'protected one'}: <b>none</b> continues anonymously (a guest on public routes, 401 <span className="font-mono">login required</span> behind <span className="font-mono">requireUser</span>), an <b>invalid</b> token is rejected with 401 even on a public route, and a <b>valid</b> one puts the user in the request context.</p>
          ) : (
          <p className="text-sm text-ink-3">Press <b>Send</b> to animate the request. Try: no Authorization header, POST to a GET-only path (405), a path with no route (404), <span className="font-mono">/static</span>-style paths without the trailing slash, or invalid JSON.</p>
          )
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
            <div className="min-w-0 space-y-3">
              <div ref={diagramRef} className="flex flex-col gap-2 md:flex-row md:items-stretch">
                <NodeBox ctx={bctx} id="client" label="client" sub="http.Client" entity="bg-e-req" className="md:w-28 md:shrink-0" />
                <div className="flex items-center justify-center md:w-auto">
                  <NodeBox ctx={bctx} id="conn" label="TCP conn" sub={reuse ? 'reused (keep-alive)' : 'new'} entity="bg-e-chan" className="w-full md:w-24" />
                </div>
                <div className="min-w-0 flex-1">
                  <NodeBox ctx={bctx} id="server" label="net/http Server · goroutine for this connection" entity="bg-e-gor">
                    {onion}
                  </NodeBox>
                </div>
                {withDB && <NodeBox ctx={bctx} id="db" label="DB" sub="*sql.DB pool" entity="bg-e-db" className="md:w-24 md:shrink-0" />}
              </div>
              <StepControls s={s} label="Request lifecycle steps" />
              {cur && (
                <StepTransition stepKey={cur} direction={dir} className="rounded-lg border border-line p-3">
                <div aria-live="polite">
                  <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
                    <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-medium uppercase', cur.dir === 'req' ? 'bg-e-req/15 text-e-req' : 'bg-ok/15 text-ok')}>{cur.dir === 'req' ? 'in →' : '← out'}</span>
                    {cur.title}
                  </div>
                  <div className="text-sm leading-relaxed text-ink-2">{cur.body}</div>
                </div>
                </StepTransition>
              )}
            </div>
            {cur && (
              <StepTransition stepKey={cur.codeLabel} direction={dir} className="min-w-0 self-start">
                <GoCode code={cur.code} hl={cur.hl} label={cur.codeLabel} />
              </StepTransition>
            )}
          </div>
        )}

        <Legend items={[{ entity: 'req', label: 'request / client', shape: '✉' }, { entity: 'gor', label: 'connection goroutine' }, { entity: 'func', label: 'middleware / mux / handler (functions)' }, { entity: 'db', label: 'database (simulated)', shape: '⛁' }]} />

        <ModelNote>
          <p><b>Real rules modeled:</b> Go 1.22+ ServeMux patterns <code>[METHOD ]/path</code> with <code>{'{name}'}</code> (one segment), <code>{'{name...}'}</code> (rest of path), trailing <code>/</code> (subtree) and <code>{'{$}'}</code> (exact). The most specific matching pattern wins; patterns where neither is more specific panic at registration. GET patterns also match HEAD. No match for the method but a match for the path → 405 with an <code>Allow</code> header; no match at all → 404; a path that only matches with a trailing slash, or an unclean path, gets a redirect (307 in go1.27). Host patterns are not modeled.</p>
          {identify ? (
            <p><b>Simplified:</b> <code>authenticate</code> wraps the whole mux, so every route (and every 404/405) is identified first. The session store is a map with one token, <code>s-ada</code> (Ada, id 1); any other Bearer token counts as invalid or expired. A real verifier would look the session up in a store or check a signed token. Handlers write plain text; timing and the Date header are illustrative.</p>
          ) : (
          <p><b>Simplified:</b> middleware wraps the whole mux (<code>logging(auth(mux))</code>), so it runs even for 404s. Timing, the Date header, request IDs and the database (ids 1, 2, 42) are illustrative. Real servers handle HTTP/2 streams in separate goroutines per request.</p>
          )}
        </ModelNote>
      </div>
    </VizFrame>
  )
}

interface BoxCtx {
  cur: Step | undefined
  sent: { reached: Set<NodeId>; status: number } | null
  steps: Step[]
  index: number
}
interface BoxProps { id: NodeId; label: ReactNode; sub?: ReactNode; entity: string; children?: ReactNode; className?: string }
function NodeBox({ id, label, sub, entity, children, className, ctx }: BoxProps & { ctx: BoxCtx }) {
  const { cur, sent, steps } = ctx
  const active = cur?.node === id
  const visited = sent && steps.slice(0, ctx.index + 1).some((x) => x.node === id)
  const skipped = sent && !sent.reached.has(id)
  return (
    <div
      className={cx(
        'relative min-w-0 rounded-lg border bg-surface p-2 transition-[border-color,box-shadow,opacity] duration-300',
        active ? 'border-accent shadow-[0_0_0_2px_var(--accent)]' : 'border-line',
        skipped && 'opacity-45',
        className,
      )}
      aria-current={active ? 'step' : undefined}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-ink">
        <span aria-hidden className={cx('inline-block h-2.5 w-2.5 shrink-0 rounded-sm', entity)} />
        {label}
        {visited && !active && <span className="text-[10px] font-normal text-ink-3">✓ visited</span>}
        {skipped && <span className="text-[10px] font-normal text-ink-3">not reached</span>}
        {active && cur && (
          <span data-flip="http-pill" className={cx('ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors duration-300', cur.dir === 'req' ? 'bg-e-req/15 text-e-req' : sent && sent.status >= 400 ? 'bg-err/15 text-err' : 'bg-ok/15 text-ok')}>
            ✉ {cur.dir === 'req' ? 'request ↓ in' : `response ↑ out${sent ? ' ' + sent.status : ''}`}
          </span>
        )}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-ink-3">{sub}</div>}
      {children && <div className="mt-2">{children}</div>}
    </div>
  )
}

function MuxTable({ res }: { res: MuxResult }) {
  const chosen = res.kind === 'match' ? res.p : null
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left font-mono text-xs">
        <thead className="text-ink-3">
          <tr><th className="py-1 pr-3 font-medium">pattern</th><th className="py-1 font-medium">result</th></tr>
        </thead>
        <tbody>
          {res.rows.map((r) => {
            const win = r.p === chosen
            return (
              <tr key={r.p.raw} className={cx('border-t border-line', win && 'bg-ok/10')}>
                <td className="py-1 pr-3 text-ink">{r.p.raw}</td>
                <td className={cx('py-1', win ? 'text-ok' : r.pathOk ? 'text-warn' : 'text-ink-3')}>
                  {win ? '✓ chosen (most specific)' : r.pathOk && !r.methodOk ? `✕ ${r.why}` : r.pathOk ? `– ${r.why}` : `✕ ${r.why}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {res.kind === '405' && <div className="mt-1 text-xs text-warn">Allow: {res.allow.join(', ')}</div>}
    </div>
  )
}
