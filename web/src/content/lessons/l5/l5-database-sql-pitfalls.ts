import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-database-sql-pitfalls',
  moduleId: 'l5-m15-database-sql',
  title: 'database/sql pitfalls',
  minutes: 12,
  objectives: [
    'Explain how an unclosed *sql.Rows starves the connection pool',
    'Always check rows.Err() after iterating',
    'Translate sql.ErrNoRows into a domain error at the storage boundary',
    'Scan nullable columns with sql.Null[T] or pointers',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "`database/sql` is small, but a few of its rules are easy to get wrong and fail in ways that don't show up in a quick test. The bugs here pass code review, work on a laptop with three rows of data, and then take production down under load or return quietly wrong results.",
    "The four classics: a `Rows` that is never closed holds a pool connection forever; a loop that ignores `rows.Err()` turns a dropped connection into a short list; `sql.ErrNoRows` leaks out of the storage layer as a 500; and a NULL column breaks `Scan` into a plain `string`. Each has a short, mechanical fix.",
  ),
  analogy: md(
    "A library with a few reading-room seats (the pool). Borrowing a book (`Query`) takes a seat until you return it (`Close`). One reader who wanders off without returning theirs costs one seat forever; enough of them and the queue at the door never moves. Meanwhile, a book with a missing chapter (`rows.Err()`) looks complete unless you check the page count at the end.",
  ),
  visual: {
    spec: { kind: 'db', props: { scenario: 'pool', maxOpen: 2 } },
    caption: md(
      "A conceptual simulation of `*sql.DB` with `SetMaxOpenConns(2)`. Every query in flight holds a connection; the others wait. A leaked `Rows` behaves like a query that never finishes: its connection is never returned, so the pool effectively shrinks by one each time it happens. The example below shows the real `database/sql` doing exactly this with a pool of one.",
    ),
  },
  internals: md(
    "### Rows owns a connection",
    "`QueryContext` checks a connection out of the pool and hands it to the returned `*sql.Rows`. The connection returns to the pool when `Next` returns false (end of data or error) or when you call `Close`. **Documented guarantee**: `Rows.Close` is idempotent and safe to defer, and calling it after the loop finished is harmless. Any early `return` or `break` without `Close` leaks the connection until the query's context is cancelled. `database/sql` watches that context and closes the rows when it is done, but it has no finalizer, so with `context.Background()` (or a long-lived context) the connection is gone for good. Inside an HTTP handler the request context ends with the request, which hides the leak in light testing and still lets it pile up under load while requests are in flight.",
    "### rows.Err()",
    "`Next` returns false both at the end of the result and when something went wrong: a network error, a server-side error part-way through, or the context being cancelled. `rows.Err()` distinguishes the two. Checking it is part of the loop, not an optional extra.",
    "### sql.ErrNoRows",
    "`Row.Scan` returns the sentinel `sql.ErrNoRows` when the query produced no rows. It is the only `database/sql` call that does: `Query` with zero rows just means `Next` is false immediately, and `Exec` reports misses through `RowsAffected`. Translate it at the repository boundary into your own `ErrNotFound`, so handlers don't depend on `database/sql` and can map it to 404.",
    "### NULL",
    "SQL NULL has no `string`, `int64` or `bool` equivalent, so `Scan` into those types fails with `converting NULL to string is unsupported`. Options:",
    "- `sql.Null[T]` (generic, Go 1.22): `V` holds the value, `Valid` is false for NULL. The older `sql.NullString`, `sql.NullInt64` and friends do the same per type.\n- A pointer destination (`var bio *string; Scan(&bio)`): nil for NULL. Convenient for JSON (`null`), but adds allocation and nil checks.\n- `COALESCE(bio, '')` in SQL when NULL and empty genuinely mean the same thing to your application.\n- Best of all, `NOT NULL` in the schema when the value is always present.",
  ),
  deepDive: md(
    "### Context cancellation and rows",
    "If the context passed to `QueryContext` is cancelled while you are iterating, `database/sql` closes the rows and `rows.Err()` returns the context error. That is one more reason a missing `rows.Err()` check returns silently truncated data: a client disconnecting mid-response can produce a \"successful\" short list in your logs.",
    "### Detecting leaks in production",
    "Watch `db.Stats()`: `InUse` that climbs and never falls back, together with rising `WaitCount` and `WaitDuration`, is the signature of leaked rows or long transactions. Linters such as `rowserrcheck` and `sqlclosecheck` (both bundled in golangci-lint) catch many of these mistakes statically.",
    "### QueryRow with many rows",
    "`QueryRowContext` on a query that returns several rows doesn't fail: `Scan` reads the first row and discards the rest. If you need \"exactly one\", enforce it with a unique constraint, or run `QueryContext` with `LIMIT 2` and fail if a second row comes back.",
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

var ErrNotFound = errors.New("user not found")

type User struct {
	ID   int64
	Name string
	Bio  sql.Null[string] // bio is a nullable column
}

const byID = \`SELECT id, name, bio FROM users WHERE id = $1\`

func getUser(ctx context.Context, db *sql.DB, id int64) (User, error) {
	var u User
	err := db.QueryRowContext(ctx, byID, id).Scan(&u.ID, &u.Name, &u.Bio)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("get user %d: %w", id, err)
	}
	return u, nil
}

func main() {
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1) // a tiny pool makes leaks visible quickly
	ctx := context.Background()

	// 1. NULL into a plain string fails.
	var id int64
	var name, bio string
	err = db.QueryRowContext(ctx, byID, 2).Scan(&id, &name, &bio)
	fmt.Println(err)

	// 2. sql.Null[string] records whether the value was NULL.
	u, err := getUser(ctx, db, 2)
	fmt.Println(u.Name, u.Bio.Valid, err)
	u, _ = getUser(ctx, db, 1)
	fmt.Printf("%s %v %q\\n", u.Name, u.Bio.Valid, u.Bio.V)

	// 3. A missing row becomes a domain error.
	_, err = getUser(ctx, db, 99)
	fmt.Println(errors.Is(err, ErrNotFound), err)

	// 4. An unclosed Rows keeps its connection checked out.
	rows, err := db.QueryContext(ctx, \`SELECT id, name, bio FROM users\`)
	if err != nil {
		log.Fatal(err)
	}
	rows.Next() // read one row and "forget" the rest (and Close)

	short, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
	defer cancel()
	_, err = getUser(short, db, 1)
	fmt.Println(err)
	fmt.Println("in use:", db.Stats().InUse, "waited:", db.Stats().WaitCount)

	rows.Close() // the connection goes back to the pool
	_, err = getUser(ctx, db, 1)
	fmt.Println("after Close:", err)
}

// ---------------------------------------------------------------------------
// A tiny in-memory driver so this program runs without PostgreSQL.

func init() { sql.Register("fake", fakeDriver{}) }

var table = [][]driver.Value{
	{int64(1), "Ada", "Wrote the first program"},
	{int64(2), "Grace", nil}, // bio IS NULL
}

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) { return fakeConn{}, nil }

type fakeConn struct{}

func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }

func (fakeConn) QueryContext(_ context.Context, _ string, args []driver.NamedValue) (driver.Rows, error) {
	r := &fakeRows{}
	for _, row := range table {
		if len(args) == 0 || row[0] == args[0].Value {
			r.data = append(r.data, row)
		}
	}
	return r, nil
}

type fakeRows struct{ data [][]driver.Value }

func (r *fakeRows) Columns() []string { return []string{"id", "name", "bio"} }
func (r *fakeRows) Close() error      { return nil }
func (r *fakeRows) Next(dest []driver.Value) error {
	if len(r.data) == 0 {
		return io.EOF
	}
	copy(dest, r.data[0])
	r.data = r.data[1:]
	return nil
}`,
    expectedOutput: `sql: Scan error on column index 2, name "bio": converting NULL to string is unsupported
Grace false <nil>
Ada true "Wrote the first program"
true user not found
get user 1: context deadline exceeded
in use: 1 waited: 1
after Close: <nil>`,
  },
  walkthrough: [
    { lines: [14, 34], text: "The repository-style function: `Bio` is a `sql.Null[string]` because the column is nullable, `sql.ErrNoRows` becomes the domain error `ErrNotFound`, and other errors are wrapped with context using `%w`." },
    { lines: [36, 43], text: "`SetMaxOpenConns(1)` shrinks the pool to a single connection so a leak becomes visible immediately. In production the same failure just takes longer." },
    { lines: [45, 49], text: "Grace's bio is NULL. Scanning it into a plain `string` fails, and the error names the column index and name. This is a real `database/sql` error message." },
    { lines: [51, 55], text: "With `sql.Null[string]`, NULL scans fine: `Valid` is false. For Ada, `Valid` is true and `V` holds the text." },
    { lines: [57, 59], text: "A missing id surfaces as `ErrNotFound`, which an HTTP layer can map to 404 without importing `database/sql`." },
    { lines: [61, 66], text: "The leak: a `Rows` is opened, one row is read and then the code moves on without `Close`. That `Rows` still holds the only connection." },
    { lines: [68, 72], text: "The next query waits for a free connection until its 100 ms deadline expires. `db.Stats()` confirms one connection in use and one wait." },
    { lines: [74, 76], text: "Closing the rows returns the connection and the same query succeeds immediately." },
  ],
  mistakes: [
    {
      title: 'Returning early from a rows loop without Close',
      wrong: `rows, err := db.QueryContext(ctx, q)
if err != nil {
	return err
}
for rows.Next() {
	// ...
	if found {
		return nil // rows still open
	}
}`,
      right: `rows, err := db.QueryContext(ctx, q)
if err != nil {
	return err
}
defer rows.Close()
for rows.Next() {
	// ...
}`,
      explanation: "Every early return leaks a connection. Under load the pool empties and all requests block waiting for connections (or fail with `context deadline exceeded`). Defer `Close` right after the error check.",
    },
    {
      title: 'Ignoring rows.Err()',
      wrong: `for rows.Next() {
	// scan and append
}
return items, nil`,
      right: `for rows.Next() {
	// scan and append
}
return items, rows.Err()`,
      explanation: "A dropped connection or cancelled context ends the loop just like the end of data. Without `rows.Err()` the caller gets a partial list and a nil error.",
    },
    {
      title: 'Leaking sql.ErrNoRows to callers',
      wrong: `func (r *Repo) Get(ctx context.Context, id int64) (User, error) {
	var u User
	err := r.db.QueryRowContext(ctx, q, id).Scan(&u.ID, &u.Name)
	return u, err
}
// handler: any error → 500`,
      right: `func (r *Repo) Get(ctx context.Context, id int64) (User, error) {
	var u User
	err := r.db.QueryRowContext(ctx, q, id).Scan(&u.ID, &u.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return u, err
}`,
      explanation: "Callers either forget to check `sql.ErrNoRows` (and return 500 for a missing resource) or must import `database/sql` to do so. Translate it once in the storage layer.",
    },
    {
      title: 'Scanning a nullable column into a plain type',
      wrong: `var deletedAt time.Time
err := row.Scan(&deletedAt) // deleted_at is NULL for live rows`,
      right: `var deletedAt sql.Null[time.Time]
err := row.Scan(&deletedAt)
if deletedAt.Valid {
	// use deletedAt.V
}`,
      explanation: md(
        "The error appears only for rows where the column is actually NULL, so it often slips through tests with complete fixture data:",
        fence(`sql: Scan error on column index 0, name "deleted_at": unsupported Scan, storing driver.Value type <nil> into type *time.Time`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Write `defer rows.Close()` on the line after the `QueryContext` error check, every time.",
    "End every rows loop with `return ..., rows.Err()`; consider linters such as `rowserrcheck` and `sqlclosecheck`.",
    "Translate `sql.ErrNoRows` to a domain `ErrNotFound` inside the repository.",
    "Prefer `NOT NULL` columns; for genuinely nullable ones use `sql.Null[T]` or pointers.",
    "Watch `db.Stats()` (InUse, WaitCount, WaitDuration) in production metrics to catch leaks early.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'Under load this service eventually stops answering. Click the line that is missing something.',
      code: `func (r *Repo) HasAdmin(ctx context.Context, team int64) (bool, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT role FROM members WHERE team_id = $1", team)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var role string
		if err := rows.Scan(&role); err != nil {
			return false, err
		}
		if role == "admin" {
			return true, nil
		}
	}
	return false, rows.Err()
}`,
      bugLines: [5],
      explanation: "There's no `defer rows.Close()` after the error check (line 5). Returning `true` early, or on a Scan error, leaves the rows open and the connection checked out. (An `EXISTS` query would be better still.)",
    },
    {
      kind: 'mcq',
      prompt: 'A `bio` column is nullable. Which Scan destination handles both NULL and non-NULL values?',
      options: ['`var bio string`', '`var bio sql.Null[string]`', '`var bio []string`', '`var bio any` then `bio.(string)`'],
      answer: 1,
      explanation: "`sql.Null[string]` implements `sql.Scanner` and sets `Valid` to false for NULL. A plain `string` fails on NULL; `any` scans but the assertion panics on nil.",
    },
    {
      kind: 'mcq',
      prompt: 'Which call can return `sql.ErrNoRows`?',
      options: [
        '`db.QueryContext` when the result is empty',
        '`db.ExecContext` when no row matched the WHERE clause',
        '`(*sql.Row).Scan` when the query returned no rows',
        '`rows.Err()` after an empty loop',
      ],
      answer: 2,
      explanation: "Only `Row.Scan` (from `QueryRow`/`QueryRowContext`) returns `ErrNoRows`. An empty `Query` result just ends the loop immediately, and `Exec` reports zero `RowsAffected`.",
    },
  ],
  exercises: [
    {
      id: 'l5-database-sql-pitfalls-ex1',
      title: 'Fix three database/sql bugs',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "Run the program: it uses a stand-in driver (at the bottom; don't change it) whose `users` table has a NULL bio for Grace. Three bugs show up:",
        "1. `Bio(ctx, db, 2)` fails on the NULL bio; it should return `\"\"` and no error.\n2. `Bio(ctx, db, 99)` returns `sql.ErrNoRows`; it should return `ErrNotFound`.\n3. After `FirstNameWithPrefix` returns, a connection is still in use. With a pool of one connection (as in the tests) the next call times out.",
      ),
      starter: `package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"log"
	"strings"
)

var ErrNotFound = errors.New("not found")

// Bio returns the user's bio, or "" if it is NULL.
// A missing user must return ErrNotFound.
func Bio(ctx context.Context, db *sql.DB, id int64) (string, error) {
	var bio string
	err := db.QueryRowContext(ctx, \`SELECT bio FROM users WHERE id = $1\`, id).Scan(&bio)
	return bio, err
}

// FirstNameWithPrefix returns the first name (by id) starting with prefix,
// or ErrNotFound.
func FirstNameWithPrefix(ctx context.Context, db *sql.DB, prefix string) (string, error) {
	rows, err := db.QueryContext(ctx, \`SELECT name FROM users ORDER BY id\`)
	if err != nil {
		return "", err
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return "", err
		}
		if strings.HasPrefix(name, prefix) {
			return name, nil
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	return "", ErrNotFound
}

func main() {
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	fmt.Println(Bio(ctx, db, 1))
	fmt.Println(Bio(ctx, db, 2))
	fmt.Println(Bio(ctx, db, 99))
	fmt.Println(FirstNameWithPrefix(ctx, db, "G"))
	fmt.Println("connections in use:", db.Stats().InUse)
}

// ---------------------------------------------------------------------------
// Stand-in driver (don't change): a users table with columns id, name, bio,
// where Grace's bio is NULL. It understands the two queries above.

func init() { sql.Register("fake", fakeDriver{}) }

var table = [][]driver.Value{
	{int64(1), "Ada", "Wrote the first program"},
	{int64(2), "Grace", nil},
	{int64(3), "Linus", "Kernel hacker"},
}

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) { return fakeConn{}, nil }

type fakeConn struct{}

func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }

func (fakeConn) QueryContext(_ context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	if strings.Contains(q, "bio") {
		r := &fakeRows{col: "bio"}
		for _, row := range table {
			if row[0] == args[0].Value {
				r.data = append(r.data, row[2])
			}
		}
		return r, nil
	}
	r := &fakeRows{col: "name"}
	for _, row := range table {
		r.data = append(r.data, row[1])
	}
	return r, nil
}

type fakeRows struct {
	col  string
	data []driver.Value
}

func (r *fakeRows) Columns() []string { return []string{r.col} }
func (r *fakeRows) Close() error      { return nil }
func (r *fakeRows) Next(dest []driver.Value) error {
	if len(r.data) == 0 {
		return io.EOF
	}
	dest[0] = r.data[0]
	r.data = r.data[1:]
	return nil
}`,
      solution: `package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"log"
	"strings"
)

var ErrNotFound = errors.New("not found")

// Bio returns the user's bio, or "" if it is NULL.
// A missing user must return ErrNotFound.
func Bio(ctx context.Context, db *sql.DB, id int64) (string, error) {
	var bio sql.Null[string]
	err := db.QueryRowContext(ctx, \`SELECT bio FROM users WHERE id = $1\`, id).Scan(&bio)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return bio.V, nil
}

// FirstNameWithPrefix returns the first name (by id) starting with prefix,
// or ErrNotFound.
func FirstNameWithPrefix(ctx context.Context, db *sql.DB, prefix string) (string, error) {
	rows, err := db.QueryContext(ctx, \`SELECT name FROM users ORDER BY id\`)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return "", err
		}
		if strings.HasPrefix(name, prefix) {
			return name, nil
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	return "", ErrNotFound
}

func main() {
	db, err := sql.Open("fake", "")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	fmt.Println(Bio(ctx, db, 1))
	fmt.Println(Bio(ctx, db, 2))
	fmt.Println(Bio(ctx, db, 99))
	fmt.Println(FirstNameWithPrefix(ctx, db, "G"))
	fmt.Println("connections in use:", db.Stats().InUse)
}

// ---------------------------------------------------------------------------
// Stand-in driver (don't change): a users table with columns id, name, bio,
// where Grace's bio is NULL. It understands the two queries above.

func init() { sql.Register("fake", fakeDriver{}) }

var table = [][]driver.Value{
	{int64(1), "Ada", "Wrote the first program"},
	{int64(2), "Grace", nil},
	{int64(3), "Linus", "Kernel hacker"},
}

type fakeDriver struct{}

func (fakeDriver) Open(string) (driver.Conn, error) { return fakeConn{}, nil }

type fakeConn struct{}

func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }

func (fakeConn) QueryContext(_ context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	if strings.Contains(q, "bio") {
		r := &fakeRows{col: "bio"}
		for _, row := range table {
			if row[0] == args[0].Value {
				r.data = append(r.data, row[2])
			}
		}
		return r, nil
	}
	r := &fakeRows{col: "name"}
	for _, row := range table {
		r.data = append(r.data, row[1])
	}
	return r, nil
}

type fakeRows struct {
	col  string
	data []driver.Value
}

func (r *fakeRows) Columns() []string { return []string{r.col} }
func (r *fakeRows) Close() error      { return nil }
func (r *fakeRows) Next(dest []driver.Value) error {
	if len(r.data) == 0 {
		return io.EOF
	}
	dest[0] = r.data[0]
	r.data = r.data[1:]
	return nil
}`,
      hints: [
        "Scan the bio into a `sql.Null[string]` and return its `.V` (empty when `Valid` is false).",
        "Check `errors.Is(err, sql.ErrNoRows)` before the generic error check and return `ErrNotFound`.",
        "`FirstNameWithPrefix` returns from inside the loop. Add `defer rows.Close()` right after the `QueryContext` error check.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"
)

func open(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("fake", "")
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return db
}

func TestBio(t *testing.T) {
	db := open(t)
	ctx := context.Background()
	if bio, err := Bio(ctx, db, 1); err != nil || bio != "Wrote the first program" {
		t.Fatalf("Bio(1) = (%q, %v)", bio, err)
	}
	if bio, err := Bio(ctx, db, 2); err != nil || bio != "" {
		t.Fatalf("Bio(2) with a NULL bio = (%q, %v), want (\\"\\", nil)", bio, err)
	}
	if _, err := Bio(ctx, db, 99); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Bio(99) error = %v, want ErrNotFound", err)
	}
}

func TestFirstNameWithPrefixReleasesConnection(t *testing.T) {
	db := open(t) // one connection only: a leak blocks the next query
	for i := 0; i < 3; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
		name, err := FirstNameWithPrefix(ctx, db, "G")
		cancel()
		if err != nil || name != "Grace" {
			t.Fatalf("call %d: got (%q, %v), want (\\"Grace\\", nil); a leaked connection makes later calls time out", i+1, name, err)
		}
		if n := db.Stats().InUse; n != 0 {
			t.Fatalf("call %d: %d connection(s) still in use after return: rows not closed", i+1, n)
		}
	}
	if _, err := FirstNameWithPrefix(context.Background(), db, "Z"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("prefix Z: err = %v, want ErrNotFound", err)
	}
}` },
      expectedOutputDescription: '`TestBio` and `TestFirstNameWithPrefixReleasesConnection` pass, and the program prints `connections in use: 0`.',
    },
  ],
  summary: [
    'An open *sql.Rows holds a pool connection; defer rows.Close() right after the error check.',
    'rows.Next() returning false may mean an error: always return rows.Err().',
    'Only Row.Scan returns sql.ErrNoRows; translate it to a domain ErrNotFound in the repository.',
    'NULL cannot scan into string, int64 or time.Time: use sql.Null[T], pointers, COALESCE, or NOT NULL columns.',
    'Leaks show up as rising InUse and WaitCount in db.Stats().',
  ],
  furtherReading: [
    { title: 'Go docs: Querying for data (handling nullable columns)', url: 'https://go.dev/doc/database/querying', kind: 'official' },
    { title: 'Package database/sql: Rows', url: 'https://pkg.go.dev/database/sql#Rows', kind: 'package' },
    { title: 'Package database/sql: Null', url: 'https://pkg.go.dev/database/sql#Null', kind: 'package' },
    { title: 'Go docs: Managing connections', url: 'https://go.dev/doc/database/manage-connections', kind: 'official' },
  ],
  glossary: ['sentinel-error', 'errors-is', 'defer', 'sql-null', 'sd-connection-pool', 'request-context'],
  thinking: {
    model:
      'Most database/sql bugs are borrowing bugs: a connection taken from the pool and never returned, an error the loop swallowed, or a NULL the destination type cannot hold. They pass every small test and appear only under load or with real data.',
    questions: [
      'Does every path out of this function close the rows, including early returns?',
      'If Next returns false, did I check whether it stopped because of an error?',
      'Can this column be NULL, and can my Go type represent that?',
      'Does a driver error type leak past the repository?',
      'What do InUse and WaitCount look like in db.Stats under load?',
    ],
    approach: [
      'Put defer rows.Close() on the line right after the Query error check, every time.',
      'End every rows loop with return rows.Err().',
      'For each nullable column, pick a representation: sql.Null[T], a pointer, COALESCE, or make it NOT NULL.',
      'Translate ErrNoRows and driver errors into domain errors at the repository boundary.',
      'Export db.Stats as metrics and alert on rising wait counts.',
    ],
    rulesOfThumb: [
      'A pool that slowly runs dry under load usually means leaked rows, not a pool that is too small.',
      'Make columns NOT NULL when you can; it removes a whole class of Scan errors.',
      'Callers above the repository should never import database/sql.',
    ],
    misconceptions: [
      {
        myth: 'A rows loop that finished without errors read every row.',
        reality: 'Next returns false on error too; only rows.Err tells you whether the loop ended normally.',
      },
    ],
    models: ['one-owner-per-resource', 'errors-are-values', 'measure-before-optimizing'],
  },
}
