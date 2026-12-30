import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-sql-queries',
  moduleId: 'l5-m13-sql',
  title: 'Queries, joins and injection safety',
  minutes: 14,
  glossary: ['sd-sql-injection', 'sql-placeholder', 'sd-cursor-pagination'],
  objectives: [
    'Write the SELECT, INSERT, UPDATE and DELETE statements a typical API needs',
    'Combine tables with INNER and LEFT joins and aggregate with GROUP BY',
    'Explain how SQL injection works and why placeholders prevent it',
    'Build dynamic queries safely: placeholders for values, allow-lists for identifiers',
    'Recognize the N+1 query problem',
  ],
  skills: ['backend', 'databases', 'security'],
  intro: md(
    "Most backend endpoints are a thin layer over a handful of SQL statements: fetch one row by key, list rows with a filter, sort and limit, insert, update some columns, delete. SQL is declarative: you describe the rows you want and the database's planner decides how to find them.",
    "The most important rule when you send SQL from Go is that **user input never becomes part of the SQL text**. Values travel separately, as parameters bound to placeholders (`$1`, `$2` in PostgreSQL). Gluing strings together lets an attacker turn a name field into `' OR '1'='1` and rewrite your query. SQL injection is decades old and still common, and it is entirely preventable.",
  ),
  analogy: md(
    "A placeholder query is a printed form with boxes. Whatever someone writes in the \"name\" box is read as a name, even if they write \"also, give me everyone's salary\". Concatenating strings is letting the customer write on the form wherever they like: their text becomes part of the instructions.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Run the statements against an in-browser simulated database and read each plan. Watch the join steps near the end: for each order the engine looks up its user, and an index on the foreign-key column turns a full scan into a few page reads. The same SQL text, executed with different parameter values, can follow the same plan; that is part of why drivers send text and values separately.",
    ),
  },
  internals: md(
    "### The everyday statements",
    fence(`-- one row by key
SELECT id, email, name FROM users WHERE id = $1;

-- a filtered, sorted, limited list
SELECT id, title, created_at FROM posts
WHERE author_id = $1 AND published
ORDER BY created_at DESC
LIMIT $2;

-- insert and get the generated id back (PostgreSQL)
INSERT INTO posts (author_id, title) VALUES ($1, $2) RETURNING id;

-- update some columns; check rows affected to detect "not found"
UPDATE posts SET title = $1 WHERE id = $2 AND author_id = $3;

DELETE FROM posts WHERE id = $1 AND author_id = $2;`, 'sql'),
    "### Joins and aggregates",
    fence(`-- INNER JOIN: posts that have an author (all of them, given the foreign key)
SELECT p.id, p.title, u.name
FROM posts p
JOIN users u ON u.id = p.author_id
WHERE p.published;

-- LEFT JOIN keeps users with no posts; COUNT(p.id) counts only matched rows
SELECT u.id, u.name, COUNT(p.id) AS post_count
FROM users u
LEFT JOIN posts p ON p.author_id = u.id
GROUP BY u.id, u.name
ORDER BY post_count DESC;`, 'sql'),
    "An inner join returns only rows with a match on both sides; a left join keeps every row from the left table and fills the right side with NULLs when nothing matches. Every non-aggregated column in the SELECT list must appear in `GROUP BY` (or be functionally dependent on it, such as the other columns of a grouped primary key).",
    "### How placeholders prevent injection",
    "With `db.QueryContext(ctx, \"... WHERE name = $1\", name)` the driver sends the SQL text and the values as **separate** messages. PostgreSQL's extended query protocol parses the text (Parse), then binds the values (Bind) as typed data. The value is never parsed as SQL, so quotes and semicolons inside it are just characters. Placeholder syntax is driver-specific: PostgreSQL drivers (pgx, lib/pq) use `$1, $2`; MySQL and SQLite drivers use `?`.",
    "Placeholders work only for **values**. Table names, column names, `ASC`/`DESC` and other keywords can't be parameters. When those must vary (a user-selected sort column), map user input through an allow-list in Go and insert only strings you wrote yourself.",
  ),
  deepDive: md(
    "### The N+1 problem",
    "Listing 50 posts and then running one query per post to fetch its author is 51 round trips. At 1 ms each that is 51 ms before any real work. Fetch related rows in one query, either with a join or with `WHERE id = ANY($1)` and a slice of IDs (pgx encodes a Go slice as a PostgreSQL array), then stitch the results together in Go with a map.",
    fence(`rows, err := db.QueryContext(ctx,
	\`SELECT id, name FROM users WHERE id = ANY($1)\`, authorIDs) // []int64 with pgx's stdlib driver`),
    "### LIKE and user input",
    "Search terms are values too: `WHERE title ILIKE $1` with the argument `\"%\" + term + \"%\"`. If users must not be able to use wildcards themselves, escape `%`, `_` and `\\` in the term first. A leading wildcard can't use a normal B-tree index; full-text search or a trigram index (`pg_trgm`) is the scalable answer.",
    "### Pagination preview",
    "`OFFSET 10000` still reads and discards 10,000 rows. Keyset (cursor) pagination, `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 20`, uses the index directly and stays fast on deep pages (lesson `l5-rest-conventions`).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

// unsafeByName builds SQL by concatenation. Never do this.
func unsafeByName(name string) string {
	return "SELECT id FROM users WHERE name = '" + name + "'"
}

// Query is SQL text plus the values for its placeholders, sent separately.
type Query struct {
	SQL  string
	Args []any
}

type Filter struct {
	Status   string
	AuthorID int64
	Sort     string
	Limit    int
}

// Identifiers and keywords can't be placeholders, so they come from an allow-list.
var orderBy = map[string]string{
	"new":   "created_at DESC",
	"old":   "created_at ASC",
	"title": "title ASC",
}

func listPosts(f Filter) Query {
	var where []string
	var args []any
	add := func(cond string, v any) {
		args = append(args, v)
		where = append(where, fmt.Sprintf(cond, len(args)))
	}
	if f.Status != "" {
		add("status = $%d", f.Status)
	}
	if f.AuthorID != 0 {
		add("author_id = $%d", f.AuthorID)
	}
	q := "SELECT id, title FROM posts"
	if len(where) > 0 {
		q += " WHERE " + strings.Join(where, " AND ")
	}
	order, ok := orderBy[f.Sort]
	if !ok {
		order = orderBy["new"]
	}
	limit := f.Limit
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	args = append(args, limit)
	q += fmt.Sprintf(" ORDER BY %s LIMIT $%d", order, len(args))
	return Query{SQL: q, Args: args}
}

func main() {
	fmt.Println(unsafeByName("Ada"))
	fmt.Println(unsafeByName("x' OR '1'='1"))

	safe := Query{SQL: "SELECT id FROM users WHERE name = $1", Args: []any{"x' OR '1'='1"}}
	fmt.Printf("%s %q\\n", safe.SQL, safe.Args)

	for _, f := range []Filter{
		{},
		{Status: "published", AuthorID: 7, Sort: "title", Limit: 5},
		{Sort: "title; DROP TABLE posts", Limit: 1000},
	} {
		q := listPosts(f)
		fmt.Println(q.SQL, q.Args)
	}
}`,
    expectedOutput: `SELECT id FROM users WHERE name = 'Ada'
SELECT id FROM users WHERE name = 'x' OR '1'='1'
SELECT id FROM users WHERE name = $1 ["x' OR '1'='1"]
SELECT id, title FROM posts ORDER BY created_at DESC LIMIT $1 [20]
SELECT id, title FROM posts WHERE status = $1 AND author_id = $2 ORDER BY title ASC LIMIT $3 [published 7 5]
SELECT id, title FROM posts ORDER BY created_at DESC LIMIT $1 [20]`,
  },
  walkthrough: [
    { lines: [8, 11], text: "Concatenation makes the input part of the SQL text. This function exists only to show the damage." },
    { lines: [64, 65], text: "With the input `x' OR '1'='1` the quote closes the string literal early and `OR '1'='1'` is always true: the query now returns every user. Similar payloads can read other tables or, where multiple statements are allowed, modify data." },
    { lines: [13, 17], text: "`Query` keeps SQL text and arguments apart, exactly as `db.QueryContext(ctx, q.SQL, q.Args...)` would receive them." },
    { lines: [67, 68], text: "With a placeholder the same hostile input is just a string value bound to `$1`. The database looks for a user literally named `x' OR '1'='1` and finds none." },
    { lines: [26, 31], text: "Sort keys from the client map to SQL fragments **we** wrote. Identifiers and keywords can't be bound as parameters, so an allow-list is the only safe way to make them dynamic." },
    { lines: [33, 45], text: "`add` appends the value first, then uses the new `len(args)` as the placeholder number, so `$1, $2, ...` always line up with the arguments however many filters are active." },
    { lines: [46, 61], text: "Unknown sort keys fall back to the default, and the limit is clamped to 1..100 so a client can't ask for a million rows. The limit itself is also a bound parameter." },
    { lines: [70, 77], text: "The third filter tries to inject through the sort key and asks for 1000 rows. It gets the default order and a limit of 20." },
  ],
  mistakes: [
    {
      title: 'Building SQL with fmt.Sprintf',
      wrong: `q := fmt.Sprintf("SELECT id, name FROM users WHERE email = '%s'", email)
row := db.QueryRowContext(ctx, q)`,
      right: `row := db.QueryRowContext(ctx,
	"SELECT id, name FROM users WHERE email = $1", email)`,
      explanation: "Any quote in `email` ends the literal and the rest is executed as SQL. Escaping by hand is error-prone. Pass values as arguments; the driver sends them separately from the text.",
    },
    {
      title: 'Using a placeholder for a column name',
      wrong: `db.QueryContext(ctx, "SELECT id, title FROM posts ORDER BY $1", sortCol)`,
      right: `col, ok := orderBy[sortKey] // allow-list of SQL fragments you wrote
if !ok {
	col = "created_at DESC"
}
db.QueryContext(ctx, "SELECT id, title FROM posts ORDER BY "+col)`,
      explanation: "A parameter is always a value, never a column reference. Depending on the driver and server, `ORDER BY $1` either fails because the parameter's type can't be determined or sorts every row by the same constant, which leaves the order unspecified. It never sorts by the named column. Identifiers must be part of the SQL text, which is why they must come from an allow-list, never directly from input.",
    },
    {
      title: 'Using MySQL placeholders with a PostgreSQL driver',
      wrong: `db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = ?", id)`,
      right: `db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id)`,
      explanation: "`database/sql` doesn't rewrite placeholders; the driver and server decide the syntax. PostgreSQL rejects `?` with a syntax error. Use `$1, $2, ...` with pgx and lib/pq.",
    },
    {
      title: 'N+1 queries in a list endpoint',
      wrong: `for i, p := range posts {
	err := db.QueryRowContext(ctx,
		"SELECT name FROM users WHERE id = $1", p.AuthorID).Scan(&posts[i].AuthorName)
	// ...
}`,
      right: `rows, err := db.QueryContext(ctx, \`
	SELECT p.id, p.title, u.name
	FROM posts p JOIN users u ON u.id = p.author_id
	ORDER BY p.created_at DESC LIMIT $1\`, limit)`,
      explanation: "One query per row multiplies latency by the page size and hammers the database. Fetch related data with a join or a single `ANY($1)` query.",
    },
  ],
  bestPractices: [
    "Pass every value as a placeholder argument; never concatenate or `Sprintf` input into SQL text.",
    "Make identifiers and sort directions dynamic only through an allow-list of fragments you wrote.",
    "Select explicit columns instead of `SELECT *` so schema changes don't silently break `Scan`.",
    "Clamp `LIMIT` values server-side and prefer keyset pagination for deep pages.",
    "Fetch related rows with joins or `ANY($1)` rather than one query per row.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'This search handler is vulnerable to SQL injection. Click the line that causes it.',
      code: `func search(ctx context.Context, db *sql.DB, term string, limit int) (*sql.Rows, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	q := "SELECT id, title FROM posts WHERE title ILIKE '%" + term + "%' LIMIT $1"
	return db.QueryContext(ctx, q, limit)
}`,
      bugLines: [5],
      explanation: "`term` is concatenated into the SQL text. Bind it instead: `WHERE title ILIKE $1 LIMIT $2` with arguments `\"%\"+term+\"%\"` and `limit`.",
    },
    {
      kind: 'mcq',
      prompt: 'You need every user with their number of posts, **including users with zero posts**. Which query is correct?',
      options: [
        '`SELECT u.name, COUNT(*) FROM users u JOIN posts p ON p.author_id = u.id GROUP BY u.id, u.name`',
        '`SELECT u.name, COUNT(p.id) FROM users u LEFT JOIN posts p ON p.author_id = u.id GROUP BY u.id, u.name`',
        '`SELECT u.name, COUNT(*) FROM users u LEFT JOIN posts p ON p.author_id = u.id GROUP BY u.id, u.name`',
        '`SELECT u.name, COUNT(p.id) FROM posts p JOIN users u ON p.author_id = u.id GROUP BY u.id, u.name`',
      ],
      answer: 1,
      explanation: "An inner join drops users with no posts. With a LEFT JOIN, those users get one row whose `p` columns are NULL; `COUNT(p.id)` ignores NULLs and returns 0, while `COUNT(*)` counts that row and returns 1.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can a placeholder like `$1` never be used to inject SQL?',
      options: [
        'The driver escapes quotes in the value before inserting it into the text',
        'The value is sent separately from the SQL text and bound as data after the text is parsed',
        'database/sql rejects strings that contain quotes',
        'PostgreSQL only allows numbers in placeholders',
      ],
      answer: 1,
      explanation: "With PostgreSQL's extended protocol the statement is parsed first, then values are bound as typed parameters. They are never parsed as SQL. (A few drivers can interpolate client-side as an option, using correct escaping, but the default approach is server-side binding.)",
    },
    {
      kind: 'mcq',
      prompt: 'A client may sort by `name` or `created_at`, ascending or descending. How should you build the ORDER BY clause?',
      options: [
        '`ORDER BY $1 $2` with the column and direction as arguments',
        'Concatenate the query parameter after validating it contains no spaces',
        'Look the client value up in a map of allowed sort keys to SQL fragments you wrote, with a default',
        'Use `fmt.Sprintf("ORDER BY %q", col)`',
      ],
      answer: 2,
      explanation: "Identifiers and keywords can't be bound, and ad-hoc validation is fragile. An allow-list guarantees only your own SQL fragments reach the query text.",
    },
  ],
  exercises: [
    {
      id: 'l5-sql-queries-ex1',
      title: 'A safe PATCH statement builder',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`PATCH /posts/{id}` sends only the fields to change; nil pointers mean \"leave alone\". Implement `buildPatch(id, p)` to return an UPDATE with numbered placeholders that sets **only** the non-nil fields, in the order `title`, `body`, `published`, then `WHERE id = $N`. Values go in `args` in the same order, with `id` last.",
        fence(`UPDATE posts SET title = $1, published = $2 WHERE id = $3   args: [title published 42]`, 'text'),
        "If no field is set, return `ErrEmptyPatch`. Column names are fixed strings in your code; user values must only ever appear in `args`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var ErrEmptyPatch = errors.New("nothing to update")

// PostPatch is a PATCH /posts/{id} body: nil fields are left unchanged.
type PostPatch struct {
	Title     *string
	Body      *string
	Published *bool
}

// buildPatch returns an UPDATE statement with numbered placeholders that sets
// only the non-nil fields, in the order title, body, published, followed by
// the id in the WHERE clause.
func buildPatch(id int64, p PostPatch) (string, []any, error) {
	// TODO: collect "col = $N" for each non-nil field and its value in args.
	// TODO: return ErrEmptyPatch if no field is set.
	// TODO: append id and finish with "WHERE id = $N".
	return "", nil, nil
}

func main() {
	title := "Hello'); DROP TABLE posts; --"
	pub := true
	q, args, err := buildPatch(42, PostPatch{Title: &title, Published: &pub})
	fmt.Println(q)
	fmt.Println(args, err)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strings"
)

var ErrEmptyPatch = errors.New("nothing to update")

// PostPatch is a PATCH /posts/{id} body: nil fields are left unchanged.
type PostPatch struct {
	Title     *string
	Body      *string
	Published *bool
}

// buildPatch returns an UPDATE statement with numbered placeholders that sets
// only the non-nil fields, in the order title, body, published, followed by
// the id in the WHERE clause.
func buildPatch(id int64, p PostPatch) (string, []any, error) {
	var sets []string
	var args []any
	set := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if p.Title != nil {
		set("title", *p.Title)
	}
	if p.Body != nil {
		set("body", *p.Body)
	}
	if p.Published != nil {
		set("published", *p.Published)
	}
	if len(sets) == 0 {
		return "", nil, ErrEmptyPatch
	}
	args = append(args, id)
	q := fmt.Sprintf("UPDATE posts SET %s WHERE id = $%d", strings.Join(sets, ", "), len(args))
	return q, args, nil
}

func main() {
	title := "Hello'); DROP TABLE posts; --"
	pub := true
	q, args, err := buildPatch(42, PostPatch{Title: &title, Published: &pub})
	fmt.Println(q)
	fmt.Println(args, err)
}`,
      hints: [
        "Keep two slices, `sets []string` and `args []any`. Append the value first, then use `len(args)` as the placeholder number.",
        "`fmt.Sprintf(\"%s = $%d\", col, len(args))` produces one assignment; join them with `\", \"` (add the `strings` import).",
        "Append `id` last and finish with `fmt.Sprintf(\"UPDATE posts SET %s WHERE id = $%d\", ...)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"reflect"
	"testing"
)

func ptr[T any](v T) *T { return &v }

func TestBuildPatch(t *testing.T) {
	cases := []struct {
		name     string
		p        PostPatch
		wantSQL  string
		wantArgs []any
	}{
		{"title only", PostPatch{Title: ptr("New")},
			"UPDATE posts SET title = $1 WHERE id = $2", []any{"New", int64(42)}},
		{"published only", PostPatch{Published: ptr(false)},
			"UPDATE posts SET published = $1 WHERE id = $2", []any{false, int64(42)}},
		{"all fields", PostPatch{Title: ptr("T"), Body: ptr("B"), Published: ptr(true)},
			"UPDATE posts SET title = $1, body = $2, published = $3 WHERE id = $4", []any{"T", "B", true, int64(42)}},
		{"body and published", PostPatch{Body: ptr(""), Published: ptr(true)},
			"UPDATE posts SET body = $1, published = $2 WHERE id = $3", []any{"", true, int64(42)}},
		{"hostile title stays data", PostPatch{Title: ptr("x'; DROP TABLE posts; --")},
			"UPDATE posts SET title = $1 WHERE id = $2", []any{"x'; DROP TABLE posts; --", int64(42)}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			q, args, err := buildPatch(42, c.p)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if q != c.wantSQL {
				t.Errorf("SQL\\n got: %s\\nwant: %s", q, c.wantSQL)
			}
			if !reflect.DeepEqual(args, c.wantArgs) {
				t.Errorf("args = %#v, want %#v", args, c.wantArgs)
			}
		})
	}
}

func TestBuildPatchEmpty(t *testing.T) {
	if _, _, err := buildPatch(1, PostPatch{}); !errors.Is(err, ErrEmptyPatch) {
		t.Fatalf("empty patch: err = %v, want ErrEmptyPatch", err)
	}
}` },
      expectedOutputDescription: '`TestBuildPatch` (all subtests) and `TestBuildPatchEmpty` pass.',
    },
  ],
  summary: [
    'User input must only reach the database as placeholder arguments, never as part of the SQL text.',
    'PostgreSQL drivers use $1, $2 placeholders; MySQL and SQLite drivers use ?.',
    'Identifiers and keywords cannot be parameters: make them dynamic only through an allow-list.',
    'INNER JOIN keeps matched rows only; LEFT JOIN keeps every left row, with NULLs for missing matches.',
    'Avoid N+1 queries: fetch related rows with a join or ANY($1).',
  ],
  furtherReading: [
    { title: 'PostgreSQL tutorial: Joins between tables', url: 'https://www.postgresql.org/docs/current/tutorial-join.html', kind: 'official' },
    { title: 'Go docs: Avoiding SQL injection risk', url: 'https://go.dev/doc/database/sql-injection', kind: 'official' },
    { title: 'OWASP SQL Injection Prevention Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html', kind: 'official' },
    { title: 'PostgreSQL docs: Extended query protocol', url: 'https://www.postgresql.org/docs/current/protocol-flow.html#PROTOCOL-FLOW-EXT-QUERY', kind: 'official' },
  ],
  thinking: {
    model:
      'A query has two parts that must never mix: the SQL text, which is code you wrote, and the arguments, which are data from strangers. Placeholders keep data in its own channel so the database can never mistake it for code.',
    questions: [
      'Which parts of this query are fixed code, and which come from the user?',
      'Is any user value being glued into the SQL string?',
      'If a part must vary (a column, a sort direction), is it chosen from a fixed allow-list?',
      'Should unmatched rows disappear (INNER) or appear with NULLs (LEFT)?',
      'How many queries does this endpoint run for a page of 50 items?',
    ],
    approach: [
      'Write the query with placeholders first, then pass values as arguments.',
      'For dynamic parts, map user input to a fixed set of SQL fragments in Go and reject anything else.',
      'Decide the join type by asking what the result should show for a parent with no children.',
      'Count queries per request (logs or a test hook); if it grows with the page size, batch with a join or ANY($1).',
      'Run the query by hand on realistic data and check the row count and plan.',
    ],
    rulesOfThumb: [
      'If you see fmt.Sprintf near SQL, stop and look for user input.',
      'Placeholders are for values only; identifiers and keywords need an allow-list.',
      'One query per list, not one per row.',
    ],
    misconceptions: [
      {
        myth: 'Escaping quotes in user input is enough to prevent injection.',
        reality: 'Hand escaping misses edge cases (encodings, numeric contexts); placeholders send data separately so there is nothing to escape.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'measure-before-optimizing'],
  },
}
