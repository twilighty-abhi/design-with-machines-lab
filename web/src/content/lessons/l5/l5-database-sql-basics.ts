import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-database-sql-basics',
  moduleId: 'l5-m15-database-sql',
  title: 'Querying with database/sql',
  minutes: 16,
  objectives: [
    'Open a *sql.DB once and share it for the life of the program',
    'Choose between QueryContext, QueryRowContext and ExecContext',
    'Iterate rows correctly: defer Close, loop with Next, Scan, then check Err',
    'Handle sql.ErrNoRows and RowsAffected to detect missing rows',
    'Pass a context to every call so queries stop when the request does',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "`database/sql` is Go's standard, driver-independent database API. Your code talks to `*sql.DB`, `*sql.Rows` and `*sql.Tx`; a **driver** registered under a name (`\"pgx\"`, `\"postgres\"`, `\"sqlite\"`) translates those calls into a particular database's wire protocol. Swapping PostgreSQL drivers, or using SQLite in a tool, doesn't change your query code.",
    "The API is small. `QueryContext` returns many rows, `QueryRowContext` returns at most one, `ExecContext` runs statements that return no rows. Results are read with `Scan` into Go variables, with conversions between database and Go types handled for you.",
    "The most important fact about the API is that `*sql.DB` is **not a connection**. It is a concurrency-safe **pool** of connections, created lazily. You open it once at startup, share it everywhere, and every query borrows a connection for as long as it needs one.",
  ),
  analogy: md(
    "`*sql.DB` is a taxi rank, not a taxi. You don't buy a taxi per trip; you ask the rank for one, ride, and the taxi goes back to the rank. `Rows` is a trip in progress: until you get out (`rows.Close`, or reading to the end), that taxi is yours and nobody else can use it.",
  ),
  visual: {
    spec: { kind: 'db', props: { scenario: 'pool', maxOpen: 3 } },
    caption: md(
      "A conceptual simulation of the pool behind `*sql.DB`. Each goroutine running a query borrows a connection and returns it when the query (and its `Rows`) is finished. Add goroutines and watch them wait when every connection is busy. Lesson `l5-connection-pooling` covers sizing; for now, notice that an unclosed `Rows` would keep a connection checked out.",
    ),
  },
  internals: md(
    "### Opening",
    fence(`import (
	"database/sql"

	_ "github.com/jackc/pgx/v5/stdlib" // registers the "pgx" driver in its init function
)

db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
if err != nil {
	return err // only a bad driver name or DSN: sql.Open doesn't connect
}
defer db.Close()

ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
defer cancel()
if err := db.PingContext(ctx); err != nil {
	return fmt.Errorf("connect to database: %w", err)
}`),
    "`sql.Open` validates its arguments and returns a pool **without connecting**. `PingContext` at startup is how you fail fast on a wrong password or an unreachable host. Create one `*sql.DB` per database and pass it to whoever needs it; it is safe for concurrent use.",
    "### The three calls",
    "- `db.QueryContext(ctx, query, args...) (*sql.Rows, error)`: many rows. The `Rows` holds a connection until it is closed or fully read.\n- `db.QueryRowContext(ctx, query, args...) *sql.Row`: at most one row. Errors are deferred to `Scan`, which returns `sql.ErrNoRows` when there is no row, and it releases the connection itself.\n- `db.ExecContext(ctx, query, args...) (sql.Result, error)`: INSERT/UPDATE/DELETE/DDL. `res.RowsAffected()` tells you how many rows changed.",
    "Every method has a version without `Context` (`Query`, `Exec`...). Prefer the `Context` versions in servers so a cancelled request or a timeout also cancels the query.",
    "### Scanning",
    "`Scan` takes **pointers**, one per selected column, in order. It converts between driver values and Go types: `int64`, `float64`, `bool`, `[]byte`, `string` and `time.Time` from the driver, into those types, other numeric widths, `*any`, or any type implementing `sql.Scanner`. A count or type mismatch is an error at run time, so select explicit columns rather than `SELECT *`.",
    "### The rows loop",
    fence(`rows, err := db.QueryContext(ctx, q, args...)
if err != nil {
	return err
}
defer rows.Close() // always: returns the connection even on early return

for rows.Next() { // false at the end of the rows, or on error
	if err := rows.Scan(&a, &b); err != nil {
		return err
	}
}
return rows.Err() // the error, if any, that made Next return false`),
    "`Next` returning false does not mean success. A broken connection or a server error mid-stream also ends the loop, and only `rows.Err()` tells you. Skipping it silently returns a truncated list.",
  ),
  deepDive: md(
    "### Spec vs implementation",
    "These behaviors are **documented API guarantees** of `database/sql`: `*sql.DB` is safe for concurrent use and manages a pool; `sql.Open` may not connect; `Row.Scan` returns `ErrNoRows`; `Rows.Close` is idempotent and `Next` closes rows automatically when it returns false. How a driver talks to the server (prepared statements, binary or text formats) is a **driver detail**. For example, pgx v5 by default prepares each distinct query once per connection and caches the prepared statement; other drivers make different choices.",
    "### Prepared statements",
    "`db.PrepareContext` returns a `*sql.Stmt` you can execute repeatedly. Because `*sql.DB` is a pool, the statement is lazily re-prepared on whichever connection runs it. In web services, explicit preparation is rarely worth it; drivers already use the extended protocol with placeholders.",
    "### Named types and generic helpers",
    "Since Go 1.22 `sql.Null[T]` handles nullable columns of any type (next lesson). A small generic helper can remove the loop boilerplate once you have written it by hand a few times:",
    fence(`func collect[T any](rows *sql.Rows, scan func(*sql.Rows) (T, error)) ([]T, error) {
	defer rows.Close()
	var out []T
	for rows.Next() {
		v, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}`),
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
	"log"
	"time"
)

type User struct {
	ID    int64
	Name  string
	Email string
}

func listUsers(ctx context.Context, db *sql.DB) ([]User, error) {
	rows, err := db.QueryContext(ctx, \`SELECT id, name, email FROM users ORDER BY id\`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Name, &u.Email); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func getUser(ctx context.Context, db *sql.DB, id int64) (User, error) {
	var u User
	err := db.QueryRowContext(ctx,
		\`SELECT id, name, email FROM users WHERE id = $1\`, id,
	).Scan(&u.ID, &u.Name, &u.Email)
	return u, err
}

func renameUser(ctx context.Context, db *sql.DB, id int64, name string) (int64, error) {
	res, err := db.ExecContext(ctx, \`UPDATE users SET name = $1 WHERE id = $2\`, name, id)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func main() {
	// With PostgreSQL: import _ "github.com/jackc/pgx/v5/stdlib"
	// and sql.Open("pgx", os.Getenv("DATABASE_URL")).
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		log.Fatal(err)
	}

	users, err := listUsers(ctx, db)
	fmt.Println(users, err)

	n, err := renameUser(ctx, db, 2, "Grace Hopper")
	fmt.Println("rows affected:", n, err)

	u, err := getUser(ctx, db, 2)
	fmt.Println(u, err)

	_, err = getUser(ctx, db, 99)
	fmt.Println(errors.Is(err, sql.ErrNoRows), err)
}

// ---------------------------------------------------------------------------
// A tiny in-memory driver so this program runs without PostgreSQL. It only
// understands the three statements above. Real drivers speak the wire protocol.

var table = [][]driver.Value{
	{int64(1), "Ada", "ada@example.com"},
	{int64(2), "Grace", "grace@example.com"},
}

func init() { sql.Register("fake", fakeDriver{}) }

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) { return fakeConn{}, nil }

type fakeConn struct{}

func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("no transactions") }

func (fakeConn) QueryContext(_ context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	r := &fakeRows{}
	for _, row := range table {
		if len(args) == 0 || row[0] == args[0].Value {
			r.data = append(r.data, row)
		}
	}
	return r, nil
}

func (fakeConn) ExecContext(_ context.Context, q string, args []driver.NamedValue) (driver.Result, error) {
	var n int64
	for _, row := range table {
		if row[0] == args[1].Value {
			row[1] = args[0].Value
			n++
		}
	}
	return driver.RowsAffected(n), nil
}

type fakeRows struct{ data [][]driver.Value }

func (r *fakeRows) Columns() []string { return []string{"id", "name", "email"} }
func (r *fakeRows) Close() error      { return nil }
func (r *fakeRows) Next(dest []driver.Value) error {
	if len(r.data) == 0 {
		return io.EOF
	}
	copy(dest, r.data[0])
	r.data = r.data[1:]
	return nil
}`,
    expectedOutput: `[{1 Ada ada@example.com} {2 Grace grace@example.com}] <nil>
rows affected: 1 <nil>
{2 Grace Hopper grace@example.com} <nil>
true sql: no rows in result set`,
  },
  walkthrough: [
    { lines: [20, 36], text: "The canonical rows loop: check the query error, `defer rows.Close()`, `Next`/`Scan` per row, and return `rows.Err()` at the end. The `Scan` destinations are pointers to struct fields, in the same order as the SELECT list." },
    { lines: [38, 44], text: "`QueryRowContext` never returns an error itself; any error (including \"no row\") surfaces from `Scan`. The `$1` placeholder carries the id separately from the SQL text." },
    { lines: [46, 52], text: "`ExecContext` for an UPDATE. `RowsAffected` is how you notice that the id didn't exist: zero rows affected is not an error from the database's point of view." },
    { lines: [54, 61], text: "`sql.Open` with a driver name and DSN. In a real service the driver is imported for its side effect and the DSN comes from configuration. The pool is closed when `main` returns." },
    { lines: [63, 67], text: "A timeout context bounds every call below, and `PingContext` forces a real connection so misconfiguration fails at startup instead of on the first request." },
    { lines: [69, 79], text: "List, update, read back, then look up a missing id. `errors.Is(err, sql.ErrNoRows)` is the reliable test; the message `sql: no rows in result set` is for humans." },
    { lines: [82, 135], text: "A stand-in driver implementing `database/sql/driver` interfaces (`Driver`, `Conn`, `QueryerContext`, `ExecerContext`, `Rows`) over a Go slice, registered in `init` like a real driver. Skip it on first reading; lesson `l5-drivers` explains this layer." },
  ],
  mistakes: [
    {
      title: 'Opening a *sql.DB per request',
      wrong: `func (h *Handler) getUser(w http.ResponseWriter, r *http.Request) {
	db, err := sql.Open("pgx", h.dsn)
	if err != nil {
		http.Error(w, "db", http.StatusInternalServerError)
		return
	}
	defer db.Close()
	// query...
}`,
      right: `type Handler struct {
	db *sql.DB // opened once in main, shared by all requests
}`,
      explanation: "Each `sql.Open` creates a new pool, so every request pays for a fresh TCP connection, TLS and authentication, and a traffic spike opens thousands of connections. Open once at startup and share the `*sql.DB`.",
    },
    {
      title: 'Forgetting rows.Close',
      wrong: `rows, err := db.QueryContext(ctx, q)
if err != nil {
	return err
}
for rows.Next() {
	if err := rows.Scan(&id); err != nil {
		return err // connection stays checked out
	}
}`,
      right: `rows, err := db.QueryContext(ctx, q)
if err != nil {
	return err
}
defer rows.Close()
for rows.Next() {
	if err := rows.Scan(&id); err != nil {
		return err
	}
}
return rows.Err()`,
      explanation: "Reading to the end closes rows automatically, but any early return leaves the `Rows` open and its connection busy. Leak enough of them and every query blocks waiting for a connection. `defer rows.Close()` right after the error check covers every path.",
    },
    {
      title: 'Treating sql.ErrNoRows as a server error',
      wrong: `if err := db.QueryRowContext(ctx, q, id).Scan(&u.Name); err != nil {
	http.Error(w, "internal error", http.StatusInternalServerError)
	return
}`,
      right: `err := db.QueryRowContext(ctx, q, id).Scan(&u.Name)
if errors.Is(err, sql.ErrNoRows) {
	http.Error(w, "not found", http.StatusNotFound)
	return
}
if err != nil {
	http.Error(w, "internal error", http.StatusInternalServerError)
	return
}`,
      explanation: "A missing row is an expected outcome, not a failure. Check `sql.ErrNoRows` with `errors.Is` before treating other errors as 500s (better still, translate it into a domain `ErrNotFound` in the repository).",
    },
    {
      title: 'Passing values instead of pointers to Scan',
      wrong: `var name string
err := row.Scan(name)`,
      right: `var name string
err := row.Scan(&name)`,
      explanation: md(
        "`Scan` must write into your variables, so it needs pointers. This compiles (the parameter type is `...any`) and fails at run time:",
        fence(`sql: Scan error on column index 0, name "name": destination not a pointer`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Open one `*sql.DB` per database at startup, `PingContext` it, and pass it explicitly (no globals).",
    "Use the `Context` variants so request cancellation and timeouts reach the database.",
    "Write `defer rows.Close()` immediately after checking the `QueryContext` error, and return `rows.Err()` after the loop.",
    "Select explicit columns and scan them in the same order.",
    "Translate `sql.ErrNoRows` and zero `RowsAffected` into domain errors such as `ErrNotFound` at the storage layer.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `sql.Open("pgx", dsn)` do?',
      options: [
        'Opens one TCP connection to the database and returns it',
        'Validates the arguments and returns a connection pool; connections are made lazily',
        'Opens MaxOpenConns connections immediately',
        'Pings the database and fails if it is unreachable',
      ],
      answer: 1,
      explanation: "`sql.Open` does not connect. Use `PingContext` to verify connectivity at startup.",
    },
    {
      kind: 'findbug',
      prompt: 'This function sometimes returns a shortened list with a nil error. Click the line that should be different.',
      code: `func titles(ctx context.Context, db *sql.DB) ([]string, error) {
	rows, err := db.QueryContext(ctx, "SELECT title FROM posts")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, nil
}`,
      bugLines: [15],
      explanation: "If the connection fails mid-iteration, `Next` returns false and the loop ends normally. Only `rows.Err()` reports it. Return `out, rows.Err()`.",
    },
    {
      kind: 'mcq',
      prompt: '`db.ExecContext(ctx, "DELETE FROM posts WHERE id = $1", 999)` succeeds, but no post 999 exists. How do you notice?',
      options: [
        'err is sql.ErrNoRows',
        'err is non-nil with a "not found" message',
        'res.RowsAffected() returns 0',
        'You can\'t; you must SELECT first',
      ],
      answer: 2,
      explanation: "Deleting zero rows is a successful statement. `RowsAffected` reports how many rows changed; `ErrNoRows` is only returned by `Row.Scan`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which call should run `SELECT count(*) FROM users`?',
      options: ['`db.ExecContext`', '`db.QueryRowContext(...).Scan(&n)`', '`db.QueryContext` without closing rows', '`db.PingContext`'],
      answer: 1,
      explanation: "Exactly one row comes back, so `QueryRowContext` is the natural fit and releases its connection after `Scan`. `ExecContext` discards result rows.",
    },
  ],
  exercises: [
    {
      id: 'l5-database-sql-basics-ex1',
      title: 'A correct rows loop',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`collectUsers` receives the result of `SELECT id, name FROM users` through a small `Rows` interface (which `*sql.Rows` satisfies, so this exact code works with a real database). Implement it:",
        "- always close the rows, on every return path;\n- `Scan` each row into a `User`, returning the first `Scan` error;\n- after the loop, return `rows.Err()` if it is non-nil, so a broken connection is not mistaken for the end of the data.",
      ),
      starter: `package main

import (
	"fmt"
)

// Rows is the part of *sql.Rows that collectUsers needs, so it can be
// tested without a database. *sql.Rows satisfies it.
type Rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
	Close() error
}

type User struct {
	ID   int64
	Name string
}

// collectUsers reads every row (columns: id, name) into a slice.
// It always closes rows, stops at the first Scan error, and reports
// any error that ended the iteration early.
func collectUsers(rows Rows) ([]User, error) {
	var users []User
	// TODO: close rows, loop with rows.Next, Scan id and name into a User,
	// and check rows.Err after the loop.
	return users, nil
}

// sliceRows is a tiny in-memory Rows for trying collectUsers out.
type sliceRows struct {
	data [][2]any
	i    int
}

func (r *sliceRows) Next() bool { r.i++; return r.i <= len(r.data) }
func (r *sliceRows) Scan(dest ...any) error {
	*dest[0].(*int64) = r.data[r.i-1][0].(int64)
	*dest[1].(*string) = r.data[r.i-1][1].(string)
	return nil
}
func (r *sliceRows) Err() error   { return nil }
func (r *sliceRows) Close() error { return nil }

func main() {
	users, err := collectUsers(&sliceRows{data: [][2]any{{int64(1), "Ada"}, {int64(2), "Grace"}}})
	fmt.Println(users, err)
}`,
      solution: `package main

import (
	"fmt"
)

// Rows is the part of *sql.Rows that collectUsers needs, so it can be
// tested without a database. *sql.Rows satisfies it.
type Rows interface {
	Next() bool
	Scan(dest ...any) error
	Err() error
	Close() error
}

type User struct {
	ID   int64
	Name string
}

// collectUsers reads every row (columns: id, name) into a slice.
// It always closes rows, stops at the first Scan error, and reports
// any error that ended the iteration early.
func collectUsers(rows Rows) ([]User, error) {
	defer rows.Close()
	var users []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Name); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return users, nil
}

// sliceRows is a tiny in-memory Rows for trying collectUsers out.
type sliceRows struct {
	data [][2]any
	i    int
}

func (r *sliceRows) Next() bool { r.i++; return r.i <= len(r.data) }
func (r *sliceRows) Scan(dest ...any) error {
	*dest[0].(*int64) = r.data[r.i-1][0].(int64)
	*dest[1].(*string) = r.data[r.i-1][1].(string)
	return nil
}
func (r *sliceRows) Err() error   { return nil }
func (r *sliceRows) Close() error { return nil }

func main() {
	users, err := collectUsers(&sliceRows{data: [][2]any{{int64(1), "Ada"}, {int64(2), "Grace"}}})
	fmt.Println(users, err)
}`,
      hints: [
        "Start with `defer rows.Close()`.",
        "Inside `for rows.Next()`, declare `var u User` and call `rows.Scan(&u.ID, &u.Name)`.",
        "After the loop: `if err := rows.Err(); err != nil { return nil, err }`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"reflect"
	"testing"
)

type fakeRows struct {
	data    [][2]any
	i       int
	scanErr error // returned by Scan for the second row
	iterErr error // returned by Err after Next reports false
	closed  bool
}

func (r *fakeRows) Next() bool {
	if r.closed {
		return false
	}
	r.i++
	return r.i <= len(r.data)
}

func (r *fakeRows) Scan(dest ...any) error {
	if r.i < 1 || r.i > len(r.data) {
		return errors.New("Scan called without a successful Next")
	}
	if r.i == 2 && r.scanErr != nil {
		return r.scanErr
	}
	if len(dest) != 2 {
		return errors.New("expected 2 destinations: id, name")
	}
	id, ok1 := dest[0].(*int64)
	name, ok2 := dest[1].(*string)
	if !ok1 || !ok2 {
		return errors.New("destinations must be *int64 and *string")
	}
	*id = r.data[r.i-1][0].(int64)
	*name = r.data[r.i-1][1].(string)
	return nil
}

func (r *fakeRows) Err() error   { return r.iterErr }
func (r *fakeRows) Close() error { r.closed = true; return nil }

func data() [][2]any {
	return [][2]any{{int64(1), "Ada"}, {int64(2), "Grace"}, {int64(3), "Linus"}}
}

func TestCollectAll(t *testing.T) {
	r := &fakeRows{data: data()}
	got, err := collectUsers(r)
	want := []User{{1, "Ada"}, {2, "Grace"}, {3, "Linus"}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("got (%v, %v), want (%v, nil)", got, err, want)
	}
	if !r.closed {
		t.Error("rows were not closed")
	}
}

func TestScanError(t *testing.T) {
	boom := errors.New("converting NULL to string is unsupported")
	r := &fakeRows{data: data(), scanErr: boom}
	_, err := collectUsers(r)
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v, want the Scan error", err)
	}
	if !r.closed {
		t.Error("rows were not closed after a Scan error")
	}
}

func TestIterationError(t *testing.T) {
	lost := errors.New("connection reset by peer")
	r := &fakeRows{data: data()[:1], iterErr: lost}
	_, err := collectUsers(r)
	if !errors.Is(err, lost) {
		t.Fatalf("err = %v, want the rows.Err() error: a truncated result must not look like success", err)
	}
	if !r.closed {
		t.Error("rows were not closed")
	}
}` },
      expectedOutputDescription: 'All three tests pass: full result, Scan error, and iteration error.',
    },
  ],
  summary: [
    '*sql.DB is a concurrency-safe connection pool: open it once, Ping it, share it.',
    'QueryContext for many rows, QueryRowContext for at most one, ExecContext for statements without rows.',
    'Rows loop: defer rows.Close(), for rows.Next() { Scan }, then return rows.Err().',
    'Row.Scan returns sql.ErrNoRows for a missing row; Exec reports misses through RowsAffected.',
    'Pass a context to every call so cancellations and timeouts reach the database.',
  ],
  furtherReading: [
    { title: 'Go docs: Accessing relational databases', url: 'https://go.dev/doc/database/', kind: 'official' },
    { title: 'Go docs: Querying for data', url: 'https://go.dev/doc/database/querying', kind: 'official' },
    { title: 'Package database/sql', url: 'https://pkg.go.dev/database/sql', kind: 'package' },
    { title: 'Tutorial: Accessing a relational database', url: 'https://go.dev/doc/tutorial/database-access', kind: 'tutorial' },
  ],
  glossary: ['context', 'interface', 'defer', 'sql-placeholder', 'sql-null', 'sd-connection-pool', 'sql-tx'],
  thinking: {
    model:
      'A *sql.DB is not a connection; it is a pool that lends connections to calls and expects them back. Every query borrows one, and the questions that matter are when it is returned and whether the call stops when the request that started it does.',
    questions: [
      'Is the *sql.DB created once and shared, or per request?',
      'How many rows does this call expect: many, at most one, or none?',
      'When does this call hand its connection back to the pool?',
      'What does "no row" mean here: a normal answer, or a bug?',
      'Does this call get the request\'s context so it stops when the client leaves?',
    ],
    approach: [
      'Open the pool in main, Ping it at startup, and pass it into repositories.',
      'Choose QueryContext, QueryRowContext or ExecContext by the number of rows expected.',
      'For Query: check the error, defer rows.Close, loop Next with Scan, return rows.Err.',
      'Decide for each lookup whether ErrNoRows or RowsAffected == 0 means not found, and return a domain error.',
      'Thread ctx from the handler down to every database call.',
    ],
    rulesOfThumb: [
      'One pool per database per process.',
      'Never call a non-Context method in server code.',
      'Scan takes pointers; the column count and order must match the destinations.',
    ],
    misconceptions: [
      {
        myth: 'sql.Open connects to the database and fails if it is down.',
        reality: 'sql.Open only validates arguments; the first real connection happens on Ping or the first query.',
      },
    ],
    models: ['one-owner-per-resource', 'errors-are-values', 'run-it-in-your-head'],
  },
}
