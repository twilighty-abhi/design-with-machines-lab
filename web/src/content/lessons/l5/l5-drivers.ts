import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-drivers',
  moduleId: 'l5-m16-drivers',
  title: 'Drivers and pgx',
  minutes: 14,
  objectives: [
    'Explain how a driver registers with database/sql and why it is imported with _',
    'Describe the database/sql/driver interfaces and optional interfaces such as QueryerContext',
    'Compare pgx through database/sql (pgx/v5/stdlib) with pgx\'s native API and pgxpool',
    'Pick a driver for PostgreSQL, MySQL and SQLite, and for tests',
    'Build a correctly escaped connection URL with net/url',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "`database/sql` contains no database code at all. It defines a pool, a user-facing API and a set of interfaces in `database/sql/driver`. A **driver** implements those interfaces for one database and registers itself under a name. `sql.Open(\"pgx\", dsn)` looks that name up in a global registry.",
    "This split is why your query code doesn't change between drivers, and why the standard library can stay small while database protocols evolve outside it. It also explains a Go idiom that puzzles newcomers: `import _ \"github.com/jackc/pgx/v5/stdlib\"`. You never call anything in that package; you import it for the side effect of its `init` function, which calls `sql.Register`.",
    "For PostgreSQL the standard choice today is **pgx** (`github.com/jackc/pgx/v5`). It can be used through `database/sql` via its `stdlib` package, or directly through its own native API and `pgxpool`, which expose more PostgreSQL features and avoid some overhead.",
  ),
  analogy: md(
    "`database/sql` is a universal power strip; drivers are plug adapters for each country's socket. The strip doesn't know about voltages, it just defines the shape it accepts. Importing a driver package is like dropping an adapter into the drawer: you never handle it directly, but now `sql.Open(\"pgx\", ...)` finds a matching one.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'driver.Driver', methods: [{ sig: 'Open(name string) (driver.Conn, error)' }] },
          { name: 'driver.Conn', methods: [{ sig: 'Prepare(query string) (driver.Stmt, error)' }, { sig: 'Close() error' }, { sig: 'Begin() (driver.Tx, error)' }] },
          { name: 'driver.Pinger', methods: [{ sig: 'Ping(ctx context.Context) error' }] },
          { name: 'driver.QueryerContext', methods: [{ sig: 'QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error)' }] },
        ],
        types: [
          { name: 'traceDriver', methods: [{ sig: 'Open(name string) (driver.Conn, error)', receiver: 'value' }] },
          { name: 'traceConn', methods: [
            { sig: 'Prepare(query string) (driver.Stmt, error)', receiver: 'value' },
            { sig: 'Close() error', receiver: 'value' },
            { sig: 'Begin() (driver.Tx, error)', receiver: 'value' },
            { sig: 'Ping(ctx context.Context) error', receiver: 'value' },
            { sig: 'QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error)', receiver: 'value' },
          ] },
        ],
      },
    },
    caption: md(
      "The example's driver types against the `database/sql/driver` interfaces. `traceConn` satisfies the required `driver.Conn` **and** the optional `driver.Pinger` and `driver.QueryerContext`. `database/sql` discovers optional interfaces at run time with type assertions: because `traceConn` has `QueryContext`, queries go straight to it instead of through `Prepare`. Real drivers implement many more optional interfaces (`ExecerContext`, `ConnBeginTx`, `SessionResetter`, `Validator`...).",
    ),
  },
  internals: md(
    "### Registration",
    fence(`// inside the driver package (e.g. pgx/v5/stdlib)
func init() {
	sql.Register("pgx", &Driver{...})
}

// in your program
import _ "github.com/jackc/pgx/v5/stdlib"

db, err := sql.Open("pgx", dsn)`),
    "`sql.Register` stores the driver in a package-level map guarded by a mutex; registering the same name twice panics. `sql.Open` with an unknown name fails with `sql: unknown driver \"postgres\" (forgotten import?)`. Common names: `\"pgx\"` (pgx stdlib), `\"postgres\"` (lib/pq), `\"mysql\"` (go-sql-driver/mysql), `\"sqlite\"` (modernc.org/sqlite, pure Go) and `\"sqlite3\"` (mattn/go-sqlite3, needs cgo).",
    "### Layers",
    "`database/sql` owns the pool, the retry of bad connections, context handling and `Scan` conversions. The driver owns the wire protocol, type encoding and server-specific errors. Optional driver interfaces let a driver offer faster paths: with `QueryerContext`, `database/sql` sends the query directly; without it, it prepares a statement, executes it and closes it.",
    "### pgx: two ways to use it",
    fence(`// 1. Through database/sql: portable API, *sql.DB pool
import _ "github.com/jackc/pgx/v5/stdlib"
db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))

// 2. Native: pgxpool + pgx API
import "github.com/jackc/pgx/v5/pgxpool"
pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
defer pool.Close()

rows, err := pool.Query(ctx, \`SELECT id, name FROM users WHERE team_id = $1\`, teamID)
users, err := pgx.CollectRows(rows, pgx.RowToStructByName[User]) // generic helpers`),
    "Choose **database/sql** when you want the standard interfaces (libraries that accept `*sql.DB`, sqlc's or migration tools' `database/sql` support, possible other databases). Choose **native pgx** for a PostgreSQL-only service that wants PostgreSQL features: `COPY` via `CopyFrom`, batches, `LISTEN/NOTIFY`, richer type mapping (arrays, ranges, jsonb into Go values) and slightly less overhead. Both use the same underlying connection code, so you can start with one and keep the option of the other.",
    "Either way, server errors arrive as `*pgconn.PgError` (with `Code`, `ConstraintName`, `Detail`...), which you inspect with `errors.As`.",
  ),
  deepDive: md(
    "### Drivers in tests",
    "SQLite is tempting for fast tests, but it differs from PostgreSQL in types, SQL dialect, locking and constraint behavior, so tests can pass against SQLite and fail in production. Common approaches:",
    "- Unit-test services against **in-memory fakes** behind repository interfaces (lesson `l5-repository`).\n- Integration-test repositories against a **real PostgreSQL**, started by Docker in CI or by `github.com/testcontainers/testcontainers-go` from the test itself. Wrap each test in a transaction that is rolled back, or create a fresh schema per test package.\n- Use SQLite only when SQLite is the production database (CLIs, desktop apps, embedded storage).",
    "### Other PostgreSQL drivers",
    "`github.com/lib/pq` is the older pure-Go driver, registered as `\"postgres\"`, and still found in many codebases. Most new projects choose pgx for its feature set and active development. Migrating is usually a matter of changing the import and driver name, then re-testing error handling (lib/pq returns `*pq.Error`, pgx returns `*pgconn.PgError`).",
    "### What a DSN looks like",
    "PostgreSQL drivers accept a URL (`postgres://user:pass@host:5432/db?sslmode=require`) or a keyword/value string (`host=... user=... sslmode=require`). In URLs, user and password must be **percent-encoded**: a password containing `@`, `/` or `#` otherwise corrupts the URL. Build URLs with `net/url` rather than `fmt.Sprintf` (this lesson's exercise).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
)

// A driver registers itself in init, which runs when its package is imported.
// That's why real drivers are imported for side effects only:
//
//	import _ "github.com/jackc/pgx/v5/stdlib" // registers "pgx"
func init() { sql.Register("trace", traceDriver{}) }

type traceDriver struct{}

func (traceDriver) Open(dsn string) (driver.Conn, error) {
	fmt.Println("  driver: Open", dsn)
	return traceConn{}, nil
}

type traceConn struct{}

func (traceConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (traceConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }
func (traceConn) Close() error {
	fmt.Println("  driver: Conn.Close")
	return nil
}

func (traceConn) Ping(context.Context) error {
	fmt.Println("  driver: Ping")
	return nil
}

func (traceConn) QueryContext(_ context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	fmt.Printf("  driver: QueryContext %q %v\\n", q, args[0].Value)
	n := args[0].Value.(int64)
	return &traceRows{left: n}, nil
}

type traceRows struct{ left, next int64 }

func (r *traceRows) Columns() []string { return []string{"n"} }
func (r *traceRows) Close() error {
	fmt.Println("  driver: Rows.Close")
	return nil
}
func (r *traceRows) Next(dest []driver.Value) error {
	if r.next == r.left {
		return io.EOF
	}
	r.next++
	dest[0] = r.next
	return nil
}

func main() {
	fmt.Println("registered:", sql.Drivers())

	_, err := sql.Open("postgres", "")
	fmt.Println(err)

	db, err := sql.Open("trace", "host=demo")
	if err != nil {
		panic(err)
	}
	fmt.Println("sql.Open returned; no connection yet")

	ctx := context.Background()
	db.PingContext(ctx)

	rows, err := db.QueryContext(ctx, "SELECT n FROM numbers WHERE n <= $1", 2)
	if err != nil {
		panic(err)
	}
	for rows.Next() {
		var n int
		rows.Scan(&n)
		fmt.Println("app: got", n)
	}
	fmt.Println("app: rows.Err =", rows.Err())

	var one int
	db.QueryRowContext(ctx, "SELECT n FROM numbers WHERE n <= $1", 1).Scan(&one)
	fmt.Println("app: one =", one, "(same connection, no new Open)")

	db.Close()

	defer func() { fmt.Println("recovered:", recover()) }()
	sql.Register("trace", traceDriver{})
}`,
    expectedOutput: `registered: [trace]
sql: unknown driver "postgres" (forgotten import?)
sql.Open returned; no connection yet
  driver: Open host=demo
  driver: Ping
  driver: QueryContext "SELECT n FROM numbers WHERE n <= $1" 2
app: got 1
app: got 2
  driver: Rows.Close
app: rows.Err = <nil>
  driver: QueryContext "SELECT n FROM numbers WHERE n <= $1" 1
  driver: Rows.Close
app: one = 1 (same connection, no new Open)
  driver: Conn.Close
recovered: sql: Register called twice for driver trace`,
  },
  walkthrough: [
    { lines: [12, 16], text: "Registration happens in `init`, exactly as in real driver packages. Importing such a package with `_` runs this `init` without giving you an identifier to use." },
    { lines: [18, 23], text: "`driver.Driver` has one method. `database/sql` calls `Open` with the DSN whenever the pool needs a new connection, never from `sql.Open` itself." },
    { lines: [25, 43], text: "`traceConn` implements the required `driver.Conn` methods plus two optional interfaces: `Pinger` and `QueryerContext`. Arguments arrive as `[]driver.NamedValue`, already converted by `database/sql` (the Go `int` 2 became `int64`)." },
    { lines: [45, 59], text: "`driver.Rows` streams results: `Next` fills `dest` with driver values and returns `io.EOF` at the end. `database/sql` converts the `int64` values into whatever `Scan` destinations you passed." },
    { lines: [61, 65], text: "`sql.Drivers()` lists registered names. Opening an unregistered name fails with the hint `forgotten import?`." },
    { lines: [67, 74], text: "`sql.Open` prints nothing from the driver: it doesn't connect. The first `Open` call happens inside `PingContext`." },
    { lines: [76, 85], text: "The query goes straight to `QueryContext` (no `Prepare`, thanks to the optional interface). When `Next` returns false, `database/sql` closes the driver rows itself and returns the connection to the pool." },
    { lines: [87, 89], text: "The second query reuses the pooled connection, so there is no second `Open`. `QueryRow` closes its rows after `Scan`." },
    { lines: [91, 95], text: "`db.Close` closes idle connections. Registering the same name again panics; drivers rely on `init` running once per program." },
  ],
  mistakes: [
    {
      title: 'Forgetting the driver import',
      wrong: `import "database/sql"

db, err := sql.Open("pgx", dsn)`,
      right: `import (
	"database/sql"

	_ "github.com/jackc/pgx/v5/stdlib"
)

db, err := sql.Open("pgx", dsn)`,
      explanation: md(
        "Without the import nothing registers the name, and `sql.Open` fails:",
        fence(`sql: unknown driver "pgx" (forgotten import?)`, 'text'),
        "Put the blank import in `main` (or the package that opens the database) so the dependency is visible where it's used.",
      ),
    },
    {
      title: 'Mixing driver names and packages',
      wrong: `import _ "github.com/jackc/pgx/v5/stdlib"

db, err := sql.Open("postgres", dsn)`,
      right: `import _ "github.com/jackc/pgx/v5/stdlib"

db, err := sql.Open("pgx", dsn)`,
      explanation: "Each driver registers its own name: pgx's stdlib registers `\"pgx\"`, while `\"postgres\"` belongs to lib/pq. Using the wrong one gives the same `unknown driver` error even though a PostgreSQL driver is imported.",
    },
    {
      title: 'Building a DSN with Sprintf',
      wrong: `dsn := fmt.Sprintf("postgres://%s:%s@%s/%s", user, pass, host, name)`,
      right: `u := url.URL{
	Scheme:   "postgres",
	User:     url.UserPassword(user, pass),
	Host:     host,
	Path:     "/" + name,
	RawQuery: "sslmode=require",
}
dsn := u.String()`,
      explanation: "A generated password containing `@`, `/`, `?` or `#` breaks URL parsing, often with a confusing error about the host or database name, and only on the environment with the unlucky password. `net/url` percent-encodes each part correctly.",
    },
    {
      title: 'Testing against SQLite when production runs PostgreSQL',
      wrong: `db, _ := sql.Open("sqlite", ":memory:") // in repository tests
// production uses pgx`,
      right: `// unit tests: in-memory fakes behind the repository interface
// integration tests: a real PostgreSQL (Docker / testcontainers-go)`,
      explanation: "Placeholder syntax (`?` vs `$1`), types, `RETURNING`/`ON CONFLICT` support, case sensitivity and locking differ. Green SQLite tests say little about PostgreSQL behavior. Test repositories against the database you run.",
    },
  ],
  bestPractices: [
    "Import exactly one driver per database with a blank import in the package that opens the connection.",
    "Default to pgx for PostgreSQL: via `pgx/v5/stdlib` when you want `database/sql` compatibility, natively with `pgxpool` for PostgreSQL-specific features.",
    "Build connection URLs with `net/url` (or read a complete URL from configuration) so credentials are escaped.",
    "Inspect server errors with `errors.As` into the driver's error type (`*pgconn.PgError` for pgx).",
    "Run repository integration tests against the same database engine and major version as production.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why is a driver imported as `import _ "github.com/jackc/pgx/v5/stdlib"`?',
      options: [
        'To make the package private to the importing file',
        'To run its init function, which registers the driver with database/sql, without using any of its identifiers',
        'To lazy-load the package on first use',
        'Because Go forbids importing drivers by name',
      ],
      answer: 1,
      explanation: "The blank identifier import runs the package's initialization (including `init`) but binds no name. Without `_`, the compiler would reject an import whose identifiers are never used.",
    },
    {
      kind: 'predict',
      prompt: 'No driver named "mysql" is registered in this program. What does it print?',
      code: `package main

import (
	"database/sql"
	"fmt"
)

func main() {
	db, err := sql.Open("mysql", "user:pw@/shop")
	fmt.Println(db == nil, err)
}`,
      answer: `true sql: unknown driver "mysql" (forgotten import?)`,
      explanation: "`sql.Open` looks the name up in the registry and fails immediately when it's missing; it returns a nil `*sql.DB`. (For a registered driver it would return a pool without connecting.)",
    },
    {
      kind: 'mcq',
      prompt: 'Which situation most favors pgx\'s native API (pgxpool) over `database/sql`?',
      options: [
        'A library that must work with several SQL databases',
        'A PostgreSQL-only service that bulk-loads data with COPY and uses LISTEN/NOTIFY',
        'A tool that uses a migration library that requires *sql.DB',
        'Code that must compile without any third-party modules',
      ],
      answer: 1,
      explanation: "`CopyFrom`, `LISTEN/NOTIFY`, batches and rich PostgreSQL types are first-class in the native API. Portability and `*sql.DB`-based libraries favor `database/sql` (pgx's stdlib adapter).",
    },
  ],
  exercises: [
    {
      id: 'l5-drivers-ex1',
      title: 'Build a safe PostgreSQL connection URL',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `DBConfig.DSN()` returning a `postgres://` URL that pgx and lib/pq accept:",
        "- port 0 means `5432`; an empty `SSLMode` means `require`;\n- add `connect_timeout=<whole seconds>` only when `ConnectTimeout > 0`;\n- user, password and query must be escaped correctly whatever they contain (the tests use `p@ss/w:rd?#%`), and IPv6 hosts such as `::1` must work.",
        "The tests parse your URL with `url.Parse` and check each part, so any correct encoding passes.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

type DBConfig struct {
	Host           string
	Port           int // 0 means 5432
	User           string
	Password       string
	Database       string
	SSLMode        string        // "" means "require"
	ConnectTimeout time.Duration // 0 means "don't set"
}

// DSN builds a postgres:// URL that pgx, lib/pq and psql all accept.
// Every part must be escaped correctly, whatever characters the password contains.
func (c DBConfig) DSN() string {
	// TODO: apply the defaults, then build the URL with net/url so that
	// user, password and query parameters are escaped.
	return fmt.Sprintf("postgres://%s:%s@%s:%d/%s?sslmode=%s",
		c.User, c.Password, c.Host, c.Port, c.Database, c.SSLMode)
}

func main() {
	c := DBConfig{Host: "db.internal", User: "app", Password: "p@ss/w:rd?#", Database: "shop", ConnectTimeout: 5 * time.Second}
	fmt.Println(c.DSN())
}`,
      solution: `package main

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"time"
)

type DBConfig struct {
	Host           string
	Port           int // 0 means 5432
	User           string
	Password       string
	Database       string
	SSLMode        string        // "" means "require"
	ConnectTimeout time.Duration // 0 means "don't set"
}

// DSN builds a postgres:// URL that pgx, lib/pq and psql all accept.
// Every part must be escaped correctly, whatever characters the password contains.
func (c DBConfig) DSN() string {
	port := c.Port
	if port == 0 {
		port = 5432
	}
	sslmode := c.SSLMode
	if sslmode == "" {
		sslmode = "require"
	}
	q := url.Values{}
	q.Set("sslmode", sslmode)
	if c.ConnectTimeout > 0 {
		q.Set("connect_timeout", strconv.Itoa(int(c.ConnectTimeout/time.Second)))
	}
	u := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword(c.User, c.Password),
		Host:     net.JoinHostPort(c.Host, strconv.Itoa(port)),
		Path:     "/" + c.Database,
		RawQuery: q.Encode(),
	}
	return u.String()
}

func main() {
	c := DBConfig{Host: "db.internal", User: "app", Password: "p@ss/w:rd?#", Database: "shop", ConnectTimeout: 5 * time.Second}
	fmt.Println(c.DSN())
}`,
      hints: [
        "Build a `url.URL{Scheme: \"postgres\", User: url.UserPassword(...), Host: ..., Path: \"/\" + db, RawQuery: ...}` and call `String()`.",
        "`net.JoinHostPort(host, strconv.Itoa(port))` adds the brackets an IPv6 address needs.",
        "Use `url.Values{}` with `Set` and `Encode()` for the query string; `int(d / time.Second)` gives whole seconds.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/url"
	"testing"
	"time"
)

func parse(t *testing.T, dsn string) *url.URL {
	t.Helper()
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("DSN %q does not parse: %v", dsn, err)
	}
	return u
}

func TestDSNEscapesEverything(t *testing.T) {
	c := DBConfig{Host: "db.internal", Port: 6432, User: "app user", Password: "p@ss/w:rd?#%", Database: "shop", SSLMode: "verify-full", ConnectTimeout: 5 * time.Second}
	u := parse(t, c.DSN())
	if u.Scheme != "postgres" {
		t.Errorf("scheme = %q, want postgres", u.Scheme)
	}
	if got := u.User.Username(); got != "app user" {
		t.Errorf("user = %q, want %q", got, "app user")
	}
	if got, _ := u.User.Password(); got != "p@ss/w:rd?#%" {
		t.Errorf("password = %q, want %q (escape it)", got, "p@ss/w:rd?#%")
	}
	if u.Hostname() != "db.internal" || u.Port() != "6432" {
		t.Errorf("host = %q port = %q", u.Hostname(), u.Port())
	}
	if u.Path != "/shop" {
		t.Errorf("path = %q, want /shop", u.Path)
	}
	q := u.Query()
	if q.Get("sslmode") != "verify-full" || q.Get("connect_timeout") != "5" {
		t.Errorf("query = %v, want sslmode=verify-full and connect_timeout=5", q)
	}
}

func TestDSNDefaults(t *testing.T) {
	u := parse(t, DBConfig{Host: "localhost", User: "u", Password: "x", Database: "d"}.DSN())
	if u.Port() != "5432" {
		t.Errorf("default port = %q, want 5432", u.Port())
	}
	q := u.Query()
	if q.Get("sslmode") != "require" {
		t.Errorf("default sslmode = %q, want require", q.Get("sslmode"))
	}
	if q.Has("connect_timeout") {
		t.Errorf("connect_timeout should be omitted when zero, got %q", q.Get("connect_timeout"))
	}
}

func TestDSNIPv6(t *testing.T) {
	u := parse(t, DBConfig{Host: "::1", User: "u", Password: "x", Database: "d"}.DSN())
	if u.Hostname() != "::1" || u.Port() != "5432" {
		t.Errorf("IPv6 host = %q port = %q, want ::1 and 5432 (use net.JoinHostPort)", u.Hostname(), u.Port())
	}
}` },
      expectedOutputDescription: 'All three DSN tests pass.',
    },
  ],
  summary: [
    'database/sql defines the API and pool; drivers implement database/sql/driver and register by name in init.',
    'Blank imports (import _ "...") exist to run a package\'s init, e.g. to register a driver.',
    'database/sql discovers optional driver interfaces (QueryerContext, Pinger...) with type assertions.',
    'pgx is the usual PostgreSQL driver: via pgx/v5/stdlib for database/sql, or natively with pgxpool for PostgreSQL features.',
    'Build DSNs with net/url and test repositories against the same database engine as production.',
  ],
  furtherReading: [
    { title: 'Package database/sql/driver', url: 'https://pkg.go.dev/database/sql/driver', kind: 'package' },
    { title: 'Go wiki: SQL database drivers', url: 'https://go.dev/wiki/SQLDrivers', kind: 'official' },
    { title: 'pgx (github.com/jackc/pgx)', url: 'https://github.com/jackc/pgx', kind: 'repo' },
    { title: 'Package github.com/jackc/pgx/v5/pgxpool', url: 'https://pkg.go.dev/github.com/jackc/pgx/v5/pgxpool', kind: 'package' },
    { title: 'Go docs: Opening a database handle', url: 'https://go.dev/doc/database/open-handle', kind: 'official' },
  ],
  glossary: ['init-function', 'blank-identifier', 'interface', 'import-path', 'sd-adapter'],
  thinking: {
    model:
      'database/sql is a socket and drivers are plugs. The standard library owns the API and the pool; a driver plugs in by registering a name, and whether you go through the socket (portable) or talk to the driver directly (more features) is the main choice.',
    questions: [
      'Which database and which driver, and is that driver maintained?',
      'Do I need database-specific features (COPY, LISTEN/NOTIFY, batch) or portability?',
      'Does the driver name in sql.Open match the package I imported?',
      'Is the connection string built safely from config, including special characters in passwords?',
      'Do my tests run against the same engine as production?',
    ],
    approach: [
      'Start with the community default for the database (pgx for PostgreSQL).',
      'Use it through database/sql unless you need native features, then use the native pool in that package only.',
      'Build the DSN with net/url so passwords with @ or / are escaped.',
      'Run repository tests against a real instance of the production engine (for example a container).',
    ],
    rulesOfThumb: [
      'One driver per database per service; mixing two pools to one database doubles connections.',
      'A blank import exists only for side effects; keep it in main or a single db package.',
      'Testing on SQLite when production runs PostgreSQL tests a different database.',
    ],
    misconceptions: [
      {
        myth: 'database/sql talks to PostgreSQL itself.',
        reality: 'It only defines interfaces and the pool; without a registered driver, sql.Open fails with an unknown-driver error.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'name-the-tradeoff'],
  },
}
