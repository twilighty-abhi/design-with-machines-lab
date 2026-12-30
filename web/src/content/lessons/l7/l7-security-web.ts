import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-security-web',
  moduleId: 'l7-m21-security',
  title: 'Web security essentials in Go',
  minutes: 16,
  objectives: [
    'Prevent SQL injection with placeholders and allow-lists',
    'Rely on html/template\'s contextual escaping, and know what bypasses it',
    'Block CSRF with http.CrossOriginProtection (Go 1.25) and understand what CORS is not',
    'Bound request sizes and time with MaxBytesReader and server timeouts',
    'Stop path traversal with os.Root (Go 1.24)',
  ],
  skills: ['security', 'backend'],
  intro: md(
    "Most web vulnerabilities come from the same root cause: **data crossing into a different language** without being encoded for it. User input becomes SQL, HTML, a file path or a URL, and the attacker's characters (`'`, `<`, `../`) change the meaning of what you built. The OWASP Top 10 lists these as injection, cross-site scripting, broken access control and so on.",
    "Go's standard library has a safe tool for most of them: `database/sql` placeholders, `html/template`, `http.CrossOriginProtection`, `http.MaxBytesReader` and `os.Root`. The job is mostly to **use them consistently** and to recognize the few APIs that switch the protection off.",
  ),
  analogy: md(
    "A bank teller reads out a customer's handwritten note to the vault. If the teller reads it verbatim, a note saying \"withdraw 10, and also open box 7\" gets both done. Placeholders and escaping are the teller's rule: the customer's text is always read out as *one quoted value*, never as instructions. CSRF protection is checking that the note came from the customer at the counter, not slipped under the door by someone else.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['POST /comments', 'GET /comments/{id}', 'GET /files/{name}'],
        middleware: ['cross-origin-protection', 'body-limit', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "Defence in layers along the request path. Cross-origin protection rejects forged browser requests before any handler runs; the body limit caps how much the server will read; auth decides who may act. Inside the handler, placeholders keep input out of SQL, `html/template` encodes output, and `os.Root` confines file access.",
    ),
  },
  internals: md(
    "### SQL injection",
    "With `db.QueryContext(ctx, \"SELECT ... WHERE email = $1\", email)`, the driver sends the query text and the value **separately** (or escapes the value correctly for the protocol). The value can never become SQL syntax. Placeholder syntax depends on the driver: `$1` for PostgreSQL drivers, `?` for MySQL and SQLite. Placeholders work for **values only**; table names, column names and `ORDER BY` directions must come from an allow-list in your code.",
    "### Cross-site scripting and html/template",
    "`html/template` understands HTML, CSS, JavaScript and URL contexts and escapes each `{{.}}` for where it appears: `<` becomes `&lt;` in text, quotes are escaped in attributes, and a URL attribute that would start with `javascript:` is replaced with `#ZgotmplZ`. `text/template` does **none** of this. The escape hatches are the typed strings `template.HTML`, `template.JS`, `template.URL` and friends: converting user input to them disables escaping.",
    "### CSRF and CrossOriginProtection",
    "A browser attaches cookies to requests to your site even when another site triggers them, so a malicious page can submit a form to `POST /transfer` with the victim's session. `http.CrossOriginProtection` (Go 1.25) rejects non-safe requests (anything but GET, HEAD and OPTIONS) that browsers mark as cross-origin with the `Sec-Fetch-Site` header (sent by all major browsers since 2023), falling back to comparing `Origin` with `Host`. Requests with neither header, such as server-to-server calls, are allowed. Safe methods must therefore never change state. `SameSite=Lax` cookies add a second layer.",
    "**CORS is not a defence.** CORS headers *relax* the browser's same-origin policy so other origins can read your responses. Adding `Access-Control-Allow-Origin: *` never protects anything; misconfigured CORS with credentials can expose data.",
    "### Resource limits",
    "An `http.Server` with zero-valued timeouts will wait forever for slow clients (slowloris). Set `ReadHeaderTimeout` at least, and `ReadTimeout`/`WriteTimeout`/`IdleTimeout` as appropriate. `http.MaxBytesReader` caps a request body; reading past the limit returns an error (`*http.MaxBytesError`) and tells the server to close the connection. JSON decoders and `ParseMultipartForm` otherwise read whatever arrives. `MaxHeaderBytes` (default 1 MB) bounds headers, and Go 1.27 adds `Server.MaxHeaderValueCount`.",
    "### Path traversal and os.Root",
    "`filepath.Join(dir, name)` cleans `..` but happily climbs **out** of `dir`, and doesn't stop a symlink inside `dir` from pointing elsewhere. `os.OpenRoot(dir)` (Go 1.24) returns an `*os.Root` whose methods (`Open`, `ReadFile`, `Create`, ...) resolve names relative to the directory and fail with `path escapes from parent` for `..`, absolute paths or symlinks that leave it. It's enforced with `openat`-style system calls, so a symlink swapped in during the check can't defeat it.",
  ),
  deepDive: md(
    "### Placeholders and allow-lists",
    fence(`// Values: always placeholders.
row := db.QueryRowContext(ctx,
	"SELECT id, name FROM users WHERE email = $1", email)

// Identifiers: map user choices onto constants you wrote.
var sortColumns = map[string]string{
	"name":    "name",
	"created": "created_at",
}

col, ok := sortColumns[r.URL.Query().Get("sort")]
if !ok {
	col = "created_at"
}
rows, err := db.QueryContext(ctx,
	"SELECT id, name FROM users ORDER BY "+col+" LIMIT $1", limit)`),
    "### A hardened server",
    fence(`srv := &http.Server{
	Addr:              ":8080",
	Handler:           http.NewCrossOriginProtection().Handler(mux),
	ReadHeaderTimeout: 5 * time.Second,
	ReadTimeout:       15 * time.Second,
	WriteTimeout:      30 * time.Second,
	IdleTimeout:       2 * time.Minute,
}`),
    "If a trusted front-end on another origin must POST to you, register it with `AddTrustedOrigin(\"https://app.example.com\")` rather than disabling the protection.",
    "### Security headers",
    "For HTML responses, a `Content-Security-Policy` that forbids inline scripts turns most XSS bugs into blocked requests. Add `X-Content-Type-Options: nosniff`, set cookies with `Secure`, `HttpOnly` and `SameSite`, and serve everything over HTTPS (with `Strict-Transport-Security` once you're sure).",
    "### Server-side request forgery (SSRF)",
    "If your service fetches a URL the user supplies (webhooks, image import), an attacker can point it at internal addresses such as cloud metadata endpoints. Allow-list hosts or schemes, and if you must accept arbitrary URLs, check the resolved IP in a custom `net.Dialer.Control` function so DNS tricks can't bypass you.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"html/template"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

var page = template.Must(template.New("c").Parse(
	\`<p>{{.Author}} said: {{.Text}}</p><a href="{{.Link}}">profile</a>\`))

type comment struct{ Author, Text, Link string }

func newMux() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /comments", func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 64) // tiny limit for the demo
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
			return
		}
		fmt.Fprintf(w, "stored %d bytes", len(body))
	})
	mux.HandleFunc("GET /comments/1", func(w http.ResponseWriter, r *http.Request) {
		c := comment{
			Author: "mallory",
			Text:   \`<script>steal(document.cookie)</script>\`,
			Link:   "javascript:alert(1)",
		}
		page.Execute(w, c)
	})
	// Reject cross-origin, state-changing browser requests (Go 1.25).
	return http.NewCrossOriginProtection().Handler(mux)
}

func do(h http.Handler, method, path, body string, headers ...string) {
	req := httptest.NewRequest(method, "https://shop.example.com"+path, strings.NewReader(body))
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	fmt.Printf("%d %s\\n", rec.Code, strings.TrimSpace(rec.Body.String()))
}

func main() {
	h := newMux()
	do(h, "POST", "/comments", "nice post", "Sec-Fetch-Site", "same-origin")
	do(h, "POST", "/comments", "nice post", "Sec-Fetch-Site", "cross-site")
	do(h, "POST", "/comments", strings.Repeat("A", 100), "Sec-Fetch-Site", "same-origin")
	do(h, "GET", "/comments/1", "")
}`,
    expectedOutput: `200 stored 9 bytes
403 cross-origin request detected from Sec-Fetch-Site header
413 request too large
200 <p>mallory said: &lt;script&gt;steal(document.cookie)&lt;/script&gt;</p><a href="#ZgotmplZ">profile</a>`,
  },
  walkthrough: [
    { lines: [12, 15], text: "An `html/template` with three values in two contexts: HTML text (`Author`, `Text`) and a URL attribute (`Link`). The escaping for each is chosen when the template is parsed, from its HTML structure." },
    { lines: [19, 27], text: "`http.MaxBytesReader` wraps the body so that reading more than 64 bytes fails. Real limits are larger (a few KB to MB, depending on the endpoint), but every endpoint that reads a body should have one." },
    { lines: [28, 35], text: "A stored-XSS attempt. In a real app these fields would come from the database, written earlier by an attacker." },
    { lines: [36, 37], text: "Wrapping the whole mux in `CrossOriginProtection` protects every state-changing route at once, including routes added later." },
    { lines: [52, 53], text: "The same POST twice: with `Sec-Fetch-Site: same-origin` (your own page's form) it is stored; with `cross-site` (a form on an attacker's page) it gets 403 before the handler runs." },
    { lines: [54, 54], text: "A 100-byte body hits the 64-byte limit: `io.ReadAll` returns an error and the handler answers 413." },
    { lines: [55, 55], text: "The script tag is rendered as harmless text (`&lt;script&gt;`), and the `javascript:` URL is replaced by `#ZgotmplZ`, html/template's marker for an unsafe value it refused to output." },
  ],
  mistakes: [
    {
      title: 'Building SQL with fmt.Sprintf',
      wrong: `q := fmt.Sprintf("SELECT id FROM users WHERE email = '%s'", email)
row := db.QueryRowContext(ctx, q)`,
      right: `row := db.QueryRowContext(ctx,
	"SELECT id FROM users WHERE email = $1", email)`,
      explanation: "An email of `' OR '1'='1` returns the first user; `'; DROP TABLE users; --` may do worse, depending on the driver. Placeholders send the value separately, so no input can change the query. `go vet` doesn't catch this; code review and linters such as gosec can.",
    },
    {
      title: 'Using text/template, or template.HTML on user input',
      wrong: `import "text/template"
// or, with html/template:
data := map[string]any{"Bio": template.HTML(user.Bio)}`,
      right: `import "html/template"
data := map[string]any{"Bio": user.Bio}`,
      explanation: "`text/template` writes values verbatim into HTML. `template.HTML(x)` tells `html/template` that `x` is already safe, which disables escaping for it. Only use the typed strings for content you generated or sanitized yourself.",
    },
    {
      title: 'Joining a user-supplied name onto a directory',
      wrong: `data, err := os.ReadFile(filepath.Join(uploadDir, r.PathValue("name")))`,
      right: `root, err := os.OpenRoot(uploadDir)
if err != nil {
	return err
}
defer root.Close()
data, err := root.ReadFile(r.PathValue("name"))`,
      explanation: md(
        "`filepath.Join` resolves `../../etc/passwd` to a path outside the directory, and symlinks inside it can point anywhere. `os.Root` refuses both:",
        fence(`openat ../secret.env: path escapes from parent`, 'text'),
      ),
    },
    {
      title: 'Changing state on GET',
      wrong: `mux.HandleFunc("GET /account/delete", deleteAccount)`,
      right: `mux.HandleFunc("POST /account/delete", deleteAccount)`,
      explanation: "CSRF protections, including `CrossOriginProtection` and `SameSite=Lax` cookies, treat GET as safe. An `<img src=\"https://bank.example.com/account/delete\">` on any page would trigger it. State changes belong on POST, PUT, PATCH or DELETE.",
    },
  ],
  bestPractices: [
    "Always use query placeholders for values and allow-lists for identifiers; never build SQL with string formatting.",
    "Render HTML only with `html/template`, and treat `template.HTML` and friends as a security review trigger.",
    "Wrap the router in `http.NewCrossOriginProtection().Handler`, and keep GET/HEAD/OPTIONS free of side effects.",
    "Set server timeouts and wrap request bodies in `http.MaxBytesReader`.",
    "Open user-named files through `os.Root`, and validate input at the boundary (length, charset, range) before using it.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'Which line allows SQL injection?',
      code: `func (s *Store) Search(ctx context.Context, name, sort string) (*sql.Rows, error) {
	cols := map[string]string{"name": "name", "age": "age"}
	col, ok := cols[sort]
	if !ok {
		col = "name"
	}
	q := "SELECT id, name FROM people WHERE name LIKE '%" + name + "%' ORDER BY " + col
	return s.db.QueryContext(ctx, q)
}`,
      bugLines: [7],
      explanation: "`name` is concatenated into the query. The `ORDER BY` column is safe because it comes from the allow-list. Fix: `\"... WHERE name LIKE $1 ORDER BY \" + col` with the argument `\"%\" + name + \"%\"`.",
    },
    {
      kind: 'predict',
      prompt: 'What does html/template output here?',
      code: `package main

import (
	"html/template"
	"os"
)

func main() {
	t := template.Must(template.New("x").Parse(\`<b title="{{.}}">{{.}}</b>\`))
	t.Execute(os.Stdout, \`"><script>x</script>\`)
}`,
      answer: `<b title="&#34;&gt;&lt;script&gt;x&lt;/script&gt;">&#34;&gt;&lt;script&gt;x&lt;/script&gt;</b>`,
      explanation: "In both the attribute and the text context, `\"`, `<` and `>` are encoded, so the input can neither close the attribute nor open a tag.",
    },
    {
      kind: 'mcq',
      prompt: 'Your API is wrapped in `http.NewCrossOriginProtection().Handler(mux)`. Which request is rejected?',
      options: [
        'GET /orders with `Sec-Fetch-Site: cross-site`',
        'POST /orders from a Go service with no Sec-Fetch-Site or Origin header',
        'POST /orders with `Sec-Fetch-Site: cross-site`',
        'POST /orders with `Sec-Fetch-Site: same-origin`',
      ],
      answer: 2,
      explanation: "Only non-safe methods from cross-origin browser contexts are rejected. GET is always allowed (so it must not change state), and requests without browser headers are assumed to be non-browser clients.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about CORS is correct?',
      options: [
        'Setting Access-Control-Allow-Origin protects an API from CSRF',
        'CORS headers relax the same-origin policy so other origins can read responses; they are not an access control for your server',
        'CORS stops servers from receiving cross-origin requests',
        'Go\'s net/http enables CORS by default',
      ],
      answer: 1,
      explanation: "The browser still sends many cross-origin requests (simple form POSTs) without any CORS check. CORS only governs whether the calling page may read the response.",
    },
  ],
  exercises: [
    {
      id: 'l7-security-web-ex1',
      title: 'Fix the path traversal',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`readUpload` serves files from the upload directory, with `name` taken from the URL. It's vulnerable: `../secret.env` reads a file next to the upload directory, and a symlink planted inside the directory can point anywhere.",
        "Fix it so that any name that resolves outside `dir` (via `..`, an absolute path, or a symlink) returns an error, while ordinary names, including subdirectories like `img/logo.txt`, keep working. The tests create real files and a symlink in a temporary directory.",
      ),
      starter: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// readUpload returns the content of an uploaded file stored under dir.
// name comes from the request URL, so it is attacker-controlled.
func readUpload(dir, name string) ([]byte, error) {
	return os.ReadFile(filepath.Join(dir, name))
}

func main() {
	base, _ := os.MkdirTemp("", "app")
	defer os.RemoveAll(base)
	uploads := filepath.Join(base, "uploads")
	os.Mkdir(uploads, 0o755)
	os.WriteFile(filepath.Join(uploads, "avatar.txt"), []byte("hello"), 0o644)
	os.WriteFile(filepath.Join(base, "secret.env"), []byte("DB_PASSWORD=hunter2"), 0o600)

	b, err := readUpload(uploads, "avatar.txt")
	fmt.Printf("%q %v\\n", b, err)
	b, err = readUpload(uploads, "../secret.env")
	fmt.Printf("%q %v\\n", b, err != nil)
}`,
      solution: `package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// readUpload returns the content of an uploaded file stored under dir.
// name comes from the request URL, so it is attacker-controlled.
func readUpload(dir, name string) ([]byte, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return root.ReadFile(name)
}

func main() {
	base, _ := os.MkdirTemp("", "app")
	defer os.RemoveAll(base)
	uploads := filepath.Join(base, "uploads")
	os.Mkdir(uploads, 0o755)
	os.WriteFile(filepath.Join(uploads, "avatar.txt"), []byte("hello"), 0o644)
	os.WriteFile(filepath.Join(base, "secret.env"), []byte("DB_PASSWORD=hunter2"), 0o600)

	b, err := readUpload(uploads, "avatar.txt")
	fmt.Printf("%q %v\\n", b, err)
	b, err = readUpload(uploads, "../secret.env")
	fmt.Printf("%q %v\\n", b, err != nil)
}`,
      hints: [
        "Cleaning or checking the string yourself is fragile and doesn't handle symlinks. Go 1.24 has a type for exactly this.",
        "`root, err := os.OpenRoot(dir)`, then `defer root.Close()`.",
        "`root.ReadFile(name)` (Go 1.25) reads a file relative to the root and fails with \"path escapes from parent\" if it would leave it. `os.OpenInRoot(dir, name)` plus `io.ReadAll` also works.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"os"
	"path/filepath"
	"testing"
)

func setup(t *testing.T) (uploads string) {
	t.Helper()
	base := t.TempDir()
	uploads = filepath.Join(base, "uploads")
	if err := os.MkdirAll(filepath.Join(uploads, "img"), 0o755); err != nil {
		t.Fatal(err)
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.WriteFile(filepath.Join(uploads, "avatar.txt"), []byte("hello"), 0o644))
	must(os.WriteFile(filepath.Join(uploads, "img", "logo.txt"), []byte("logo"), 0o644))
	must(os.WriteFile(filepath.Join(base, "secret.env"), []byte("DB_PASSWORD=hunter2"), 0o600))
	// A symlink planted inside uploads that points outside it.
	must(os.Symlink(filepath.Join(base, "secret.env"), filepath.Join(uploads, "innocent.txt")))
	return uploads
}

func TestReadsFilesInside(t *testing.T) {
	uploads := setup(t)
	for name, want := range map[string]string{"avatar.txt": "hello", "img/logo.txt": "logo", "img/../avatar.txt": "hello"} {
		got, err := readUpload(uploads, name)
		if err != nil || string(got) != want {
			t.Errorf("readUpload(%q) = %q, %v; want %q, nil", name, got, err, want)
		}
	}
}

func TestRejectsEscapes(t *testing.T) {
	uploads := setup(t)
	for _, name := range []string{"../secret.env", "img/../../secret.env", "innocent.txt", filepath.Join(filepath.Dir(uploads), "secret.env")} {
		got, err := readUpload(uploads, name)
		if err == nil {
			t.Errorf("readUpload(%q) = %q; want an error (path escapes the upload directory)", name, got)
		}
	}
}` },
      expectedOutputDescription: '`TestReadsFilesInside` and `TestRejectsEscapes` pass.',
    },
  ],
  summary: [
    'Injection bugs come from data becoming code; encode for the target language or keep data separate.',
    'Use SQL placeholders for values and allow-lists for identifiers.',
    'html/template escapes by context; text/template and template.HTML on user input don\'t.',
    'http.CrossOriginProtection blocks cross-origin state-changing browser requests; CORS is not a defence.',
    'Bound requests with MaxBytesReader and server timeouts, and confine file access with os.Root.',
  ],
  furtherReading: [
    { title: 'Go Security Best Practices', url: 'https://go.dev/doc/security/best-practices', kind: 'official' },
    { title: 'Package html/template', url: 'https://pkg.go.dev/html/template', kind: 'package' },
    { title: 'net/http: CrossOriginProtection', url: 'https://pkg.go.dev/net/http#CrossOriginProtection', kind: 'package' },
    { title: 'Go blog: Traversal-resistant file APIs', url: 'https://go.dev/blog/osroot', kind: 'blog' },
    { title: 'OWASP Top 10', url: 'https://owasp.org/www-project-top-ten/', kind: 'official' },
  ],
  glossary: ['middleware', 'httptest', 'net-http', 'cross-origin-protection', 'os-root', 'slowloris', 'sd-sql-injection', 'sd-ssrf'],
  thinking: {
    model:
      'Every injection bug is the same bug: data crossed into another language (SQL, HTML, a file path, a URL) and was read as code. Find every place your program builds something another interpreter will read, and make sure data goes through that language\'s encoder or a separate channel, never through string concatenation.',
    questions: [
      'Where does untrusted data enter, and into which interpreter does it eventually flow: SQL, HTML, filesystem, URL, shell?',
      'Is the safe API used at that boundary (placeholders, `html/template`, `os.Root`), or has something switched it off?',
      'Can a page on another site make the user\'s browser change state here using their cookies?',
      'How big and how slow may a request be before the server refuses it?',
      'If the server fetches a URL the user supplied, which internal addresses could it reach?',
    ],
    approach: [
      'List every sink: queries, templates, file paths, outbound URLs, redirects, commands.',
      'Trace each sink back to its inputs and mark the ones an attacker controls.',
      'Apply the matching tool: placeholders and allow-lists, `html/template`, `os.Root`, URL and IP allow-lists.',
      'Wrap the server: `CrossOriginProtection` for state changes, `MaxBytesReader`, read and header timeouts, security headers.',
      'Write a test per sink with a hostile input such as `\' OR 1=1 --`, `<script>` or `../../etc/passwd`.',
    ],
    rulesOfThumb: [
      'Placeholders for values, allow-lists for identifiers such as column names and sort directions.',
      'Search for `fmt.Sprintf` near SQL and for `template.HTML`; that is where protections get bypassed.',
      'A GET request must never change state.',
      'Every public server sets `ReadHeaderTimeout` and a body size limit.',
    ],
    misconceptions: [
      {
        myth: 'CORS protects my API from other sites.',
        reality: 'CORS relaxes the browser\'s same-origin rules for reading responses. It does not stop a cross-site request from being sent, so CSRF needs its own defence.',
      },
      {
        myth: 'Input validation prevents injection.',
        reality: 'Validation helps, but the real fix is encoding at the point of use; input that passes validation can still contain a quote.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts'],
  },
}
