import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-postgresql',
  moduleId: 'l5-m14-postgresql',
  title: 'PostgreSQL for Go developers',
  minutes: 16,
  glossary: ['sql-null', 'sd-mvcc', 'sd-explain'],
  objectives: [
    'Run PostgreSQL locally and connect with a connection URL',
    'Use RETURNING and INSERT ... ON CONFLICT to save round trips and race-free upserts',
    'Choose PostgreSQL types that map cleanly to Go, including timestamptz and jsonb',
    'Implement sql.Scanner and driver.Valuer for a JSON column',
    'Read EXPLAIN and EXPLAIN ANALYZE output to see whether an index is used',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "PostgreSQL is the default relational database for Go services: open source, strict about data, and rich in features that remove application code. This lesson covers the features you'll use every week from Go: `RETURNING`, upserts with `ON CONFLICT`, `timestamptz`, `jsonb`, and `EXPLAIN`.",
    "These features matter because each one replaces something fragile. `RETURNING` replaces an extra `SELECT` after an insert. `ON CONFLICT` replaces a racy check-then-insert. `jsonb` gives you a flexible, indexable column for data that really is schemaless, while the rest of the table stays strict. `EXPLAIN` replaces guessing about performance.",
  ),
  analogy: md(
    "If SQL is a common language, PostgreSQL is a particular, very capable speaker of it with some useful idioms of its own. You can talk to it in textbook SQL, but \"insert this, and if it's already there update it, and tell me the id either way\" is one sentence in PostgreSQL and three nervous ones elsewhere.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Run each `EXPLAIN ANALYZE` step and compare the estimated and actual rows and pages. Notice that creating an index doesn't guarantee it is used: the planner compares the estimated cost of a sequential scan with an index scan. This is a simulated engine with a toy cost model; real PostgreSQL output has the same shape (plan nodes, `cost=`, `rows=`, `actual time=`).",
    ),
  },
  internals: md(
    "### Run it locally",
    fence(`docker run --name pg -e POSTGRES_PASSWORD=secret -p 5432:5432 -d postgres:17
psql "postgres://postgres:secret@localhost:5432/postgres"

# the same URL is what your Go service reads, usually from DATABASE_URL:
DATABASE_URL=postgres://postgres:secret@localhost:5432/postgres?sslmode=disable`, 'sh'),
    "Pin a major version in the image tag so everyone develops against the same server as production. `sslmode=disable` is for local development only.",
    "### RETURNING",
    fence(`INSERT INTO users (email, name) VALUES ($1, $2)
RETURNING id, created_at;`, 'sql'),
    "`INSERT`, `UPDATE` and `DELETE` can return columns of the affected rows, including defaults and generated IDs. From Go, run it with `QueryRowContext(...).Scan(&id, &createdAt)` rather than `ExecContext`. (`Result.LastInsertId` is not supported by PostgreSQL drivers; `RETURNING` is the replacement.)",
    "### Upserts with ON CONFLICT",
    fence(`INSERT INTO users (email, name) VALUES ($1, $2)
ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
RETURNING id;

INSERT INTO post_tags (post_id, tag_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING;`, 'sql'),
    "`ON CONFLICT (email)` names the unique index to arbitrate on; `EXCLUDED` is the row you tried to insert. The target must match the index exactly: with the case-insensitive unique index on `lower(email)` recommended in [Schema design and constraints](/lesson/l5-sql-schema), write `ON CONFLICT (lower(email))`, or PostgreSQL reports that no matching constraint exists. The statement is atomic, so two concurrent upserts can't both insert. With `DO NOTHING`, a conflicting row returns **no rows**, so `QueryRow(...).Scan` gets `sql.ErrNoRows`.",
    "### Types that map to Go",
    "- `bigint` ↔ `int64`; `integer` ↔ `int32`; `text` ↔ `string`; `boolean` ↔ `bool`; `bytea` ↔ `[]byte`.\n- `timestamptz` ↔ `time.Time`. It stores an absolute instant (internally UTC) and is almost always what you want. Plain `timestamp` has no time zone, so its meaning depends on whoever wrote it.\n- `uuid` (`gen_random_uuid()` is built in since PostgreSQL 13) ↔ `string` or a UUID type.\n- `numeric` ↔ a decimal type or `string`; `float8` ↔ `float64` only for measurements, never money.\n- `jsonb` ↔ `[]byte`, `json.RawMessage`, or your own type with `Scan` and `Value` methods (this lesson's example). pgx's native API can also encode and decode jsonb to Go values directly.",
    "`jsonb` stores parsed, binary JSON. Query it with `->` (get JSON), `->>` (get text) and containment `@>`, and index it with GIN: `CREATE INDEX ON users USING gin (settings)`. Use it for genuinely variable data (feature flags, webhook payloads), not to avoid designing tables.",
    "### EXPLAIN",
    fence(`EXPLAIN ANALYZE SELECT id, title FROM posts WHERE author_id = 42 ORDER BY created_at DESC LIMIT 20;

 Limit  (cost=0.29..8.31 rows=1 width=40) (actual time=0.021..0.023 rows=3 loops=1)
   ->  Index Scan using posts_author_created_idx on posts  (cost=0.29..8.31 rows=1 width=40) (actual ...)
         Index Cond: (author_id = 42)`, 'text'),
    "> Illustrative output: numbers vary with data and version, and the actual-time details are abbreviated here.",
    "`EXPLAIN` shows the plan the planner chose with its **estimates**; `EXPLAIN ANALYZE` also **runs** the statement and adds actual rows and time. Look for `Seq Scan` on big tables in hot queries, estimated rows wildly different from actual rows (stale statistics; run `ANALYZE`), and `Sort` nodes an index could avoid. Because `ANALYZE` executes the statement, wrap data-changing statements in `BEGIN; ... ROLLBACK;`.",
  ),
  deepDive: md(
    "### The same thing from Go with pgx",
    fence(`pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL")) // github.com/jackc/pgx/v5/pgxpool
if err != nil {
	return err
}
defer pool.Close()

var id int64
err = pool.QueryRow(ctx, \`
	INSERT INTO users (email, name) VALUES ($1, $2)
	ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
	RETURNING id\`, email, name).Scan(&id)`),
    "The `database/sql` version is identical apart from `db.QueryRowContext`. Lessons `l5-database-sql-basics` and `l5-drivers` compare the two APIs.",
    "### Why Scan must not keep the []byte",
    "For `[]byte` sources, `database/sql` documents that the memory belongs to the driver and may be reused after the next call to `Next` or `Scan`. `json.Unmarshal` copies what it needs, so the example is safe, but a `Scan` that stores `src` directly must copy it first (`bytes.Clone`).",
    "### Other features worth knowing",
    "- `LISTEN`/`NOTIFY`: lightweight pub/sub over the database connection.\n- `SELECT ... FOR UPDATE SKIP LOCKED`: the basis of Postgres-backed job queues (lesson `l5-background-jobs`).\n- Generated columns, partial indexes (`WHERE deleted_at IS NULL`) and expression indexes (`lower(email)`).\n- `COPY` for bulk loading; pgx exposes it as `CopyFrom`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// Settings is stored in a jsonb column: settings jsonb NOT NULL DEFAULT '{}'.
type Settings struct {
	Theme string \`json:"theme"\`
	Beta  bool   \`json:"beta,omitempty"\`
}

// Value implements driver.Valuer: Go -> database (used for query arguments).
func (s Settings) Value() (driver.Value, error) {
	return json.Marshal(s)
}

// Scan implements sql.Scanner: database -> Go (used by rows.Scan).
func (s *Settings) Scan(src any) error {
	*s = Settings{} // don't merge into old values when a variable is reused
	switch v := src.(type) {
	case []byte:
		return json.Unmarshal(v, s)
	case string:
		return json.Unmarshal([]byte(v), s)
	case nil: // SQL NULL
		return nil
	default:
		return fmt.Errorf("settings: cannot scan %T", src)
	}
}

// Compile-time checks that the methods have the right signatures.
var (
	_ driver.Valuer = Settings{}
	_ sql.Scanner   = (*Settings)(nil)
)

func main() {
	v, err := Settings{Theme: "dark", Beta: true}.Value()
	fmt.Printf("%s %v\\n", v, err)

	// What a driver hands to Scan for a jsonb column.
	for _, src := range []any{
		[]byte(\`{"theme":"light"}\`),
		\`{"theme":"solarized","beta":true}\`,
		nil,
		int64(42),
	} {
		var s Settings
		err := s.Scan(src)
		fmt.Printf("%+v %v\\n", s, err)
	}
}`,
    expectedOutput: `{"theme":"dark","beta":true} <nil>
{Theme:light Beta:false} <nil>
{Theme:solarized Beta:true} <nil>
{Theme: Beta:false} <nil>
{Theme: Beta:false} settings: cannot scan int64`,
  },
  walkthrough: [
    { lines: [10, 14], text: "A Go struct for a `jsonb` column. The JSON tags define the stored document; `omitempty` keeps false flags out of it." },
    { lines: [16, 19], text: "`Value` makes `Settings` usable as a query argument: `db.ExecContext(ctx, \"UPDATE users SET settings = $1 WHERE id = $2\", s, id)`. Returning `[]byte` is allowed because `[]byte` is one of the `driver.Value` types." },
    { lines: [21, 34], text: "`Scan` is called by `rows.Scan(&s)`. Drivers usually deliver jsonb as `[]byte`, sometimes as `string`; SQL NULL arrives as `nil`. Resetting `*s` first matters because `json.Unmarshal` into a struct only overwrites fields present in the JSON." },
    { lines: [36, 40], text: "Blank-identifier assertions make the compiler verify the method sets. Note the receivers: `Value` on the value type, `Scan` on the pointer, because it must modify the destination." },
    { lines: [42, 44], text: "`Value` produces the JSON bytes that would be sent as the parameter." },
    { lines: [46, 57], text: "Feeding `Scan` what a driver might deliver: bytes, a string, NULL and an unexpected type. The last one returns an error, which `rows.Scan` would pass back to you with the column index added." },
  ],
  mistakes: [
    {
      title: 'Expecting a row from ON CONFLICT DO NOTHING',
      wrong: `err := db.QueryRowContext(ctx, \`
	INSERT INTO users (email, name) VALUES ($1, $2)
	ON CONFLICT (email) DO NOTHING
	RETURNING id\`, email, name).Scan(&id)
// err is sql.ErrNoRows when the email exists`,
      right: `err := db.QueryRowContext(ctx, \`
	INSERT INTO users (email, name) VALUES ($1, $2)
	ON CONFLICT (email) DO NOTHING
	RETURNING id\`, email, name).Scan(&id)
if errors.Is(err, sql.ErrNoRows) {
	return ErrEmailTaken
}`,
      explanation: "`RETURNING` only returns rows that were actually inserted or updated. When the conflict path does nothing, the result is empty and `Scan` returns `sql.ErrNoRows`. Handle it, or use `DO UPDATE` if you need the existing ID.",
    },
    {
      title: 'Using timestamp instead of timestamptz',
      wrong: `created_at timestamp NOT NULL DEFAULT now()`,
      right: `created_at timestamptz NOT NULL DEFAULT now()`,
      explanation: "`timestamp` (without time zone) stores a wall-clock reading with no zone. `now()` is converted using the session's `TimeZone` setting, so servers or sessions with different settings store different readings for the same instant. `timestamptz` stores an absolute instant and maps cleanly to `time.Time`.",
    },
    {
      title: 'Running EXPLAIN ANALYZE on a write in production',
      wrong: `EXPLAIN ANALYZE DELETE FROM sessions WHERE expires_at < now();`,
      right: `BEGIN;
EXPLAIN ANALYZE DELETE FROM sessions WHERE expires_at < now();
ROLLBACK;`,
      explanation: "`EXPLAIN ANALYZE` executes the statement to measure it, so the rows really are deleted. Wrap writes in a transaction and roll back, or use plain `EXPLAIN` to see only the estimated plan.",
    },
    {
      title: 'A jsonb Scan that ignores string and NULL',
      wrong: `func (s *Settings) Scan(src any) error {
	return json.Unmarshal(src.([]byte), s)
}`,
      right: `func (s *Settings) Scan(src any) error {
	*s = Settings{}
	switch v := src.(type) {
	case []byte:
		return json.Unmarshal(v, s)
	case string:
		return json.Unmarshal([]byte(v), s)
	case nil:
		return nil
	}
	return fmt.Errorf("settings: cannot scan %T", src)
}`,
      explanation: "The unchecked assertion panics on a NULL column (`interface conversion: interface {} is nil, not []uint8`) or with a driver that delivers strings. Handle each source type explicitly.",
    },
  ],
  bestPractices: [
    "Pin the PostgreSQL major version for local development, CI and production.",
    "Use `RETURNING` to get generated values, and `ON CONFLICT` for atomic upserts instead of select-then-insert.",
    "Use `timestamptz`, `bigint` IDs (or `uuid`), `text`, and `jsonb` only for genuinely variable data.",
    "Implement `Scan` and `Value` for custom column types, with compile-time interface assertions.",
    "Check hot queries with `EXPLAIN ANALYZE` (inside `BEGIN ... ROLLBACK` for writes) before and after adding an index.",
  ],
  quiz: [
    {
      kind: 'findbug',
      prompt: 'PostgreSQL rejects this upsert. Click the line responsible.',
      code: `INSERT INTO users (email, name)
VALUES ($1, $2)
ON CONFLICT DO UPDATE
SET name = EXCLUDED.name
RETURNING id;`,
      bugLines: [3],
      explanation: "`DO UPDATE` needs a conflict target so PostgreSQL knows which unique index arbitrates: `ON CONFLICT (email) DO UPDATE ...`. Without it the server reports `ON CONFLICT DO UPDATE requires inference specification or constraint name`. Only `DO NOTHING` may omit the target.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `EXPLAIN ANALYZE UPDATE accounts SET balance = 0` do?',
      options: [
        'Shows the estimated plan without touching any rows',
        'Runs the UPDATE for real and reports actual rows and timings',
        'Runs the UPDATE inside an automatic transaction that is always rolled back',
        'Fails, because EXPLAIN only works with SELECT',
      ],
      answer: 1,
      explanation: "ANALYZE executes the statement. Every balance becomes 0 unless you wrap it in `BEGIN` ... `ROLLBACK`.",
    },
    {
      kind: 'mcq',
      prompt: 'You need the generated `id` of a newly inserted row from Go with a PostgreSQL driver. What do you do?',
      options: [
        'Call `res.LastInsertId()` on the result of `ExecContext`',
        'Run `SELECT max(id) FROM users` right after the insert',
        'Add `RETURNING id` and use `QueryRowContext(...).Scan(&id)`',
        'Generate the id with `rand.Int63()` in Go',
      ],
      answer: 2,
      explanation: "PostgreSQL drivers don't support `LastInsertId`. `SELECT max(id)` races with concurrent inserts. `RETURNING` gives the exact value in the same round trip.",
    },
    {
      kind: 'mcq',
      prompt: 'Which column type should store "when this order was placed"?',
      options: ['`timestamp`', '`timestamptz`', '`text` in RFC 3339 format', '`bigint` of Unix nanoseconds'],
      answer: 1,
      explanation: "`timestamptz` stores an absolute instant, supports date arithmetic and indexing, and maps to `time.Time`. Text and integers lose type safety and the database's date functions.",
    },
  ],
  exercises: [
    {
      id: 'l5-postgresql-ex1',
      title: 'A jsonb-backed Tags type',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Posts store their tags in `tags jsonb NOT NULL DEFAULT '[]'`. Implement `Value` and `Scan` for `Tags` so it can be passed as a query argument and used as a scan destination:",
        "- `Value` returns the JSON array as `[]byte`. A **nil** `Tags` is stored as `[]`, never `null`.\n- `Scan` accepts `[]byte` or `string` containing a JSON array. A reused variable must not keep old tags. SQL NULL (`nil`) gives empty tags and no error. Any other source type, or JSON that isn't an array of strings, returns an error.",
      ),
      starter: `package main

import (
	"database/sql"
	"database/sql/driver"
	"fmt"
)

// Tags is stored as a JSON array in a jsonb column.
type Tags []string

// Value encodes the tags as JSON. A nil Tags is stored as [] (not NULL).
func (t Tags) Value() (driver.Value, error) {
	// TODO
	return nil, nil
}

// Scan decodes a JSON array from []byte or string. SQL NULL gives empty tags.
func (t *Tags) Scan(src any) error {
	// TODO
	return nil
}

var (
	_ driver.Valuer = Tags(nil)
	_ sql.Scanner   = (*Tags)(nil)
)

func main() {
	v, _ := Tags{"go", "sql"}.Value()
	fmt.Printf("%s\\n", v)
	var t Tags
	fmt.Println(t.Scan(\`["a","b"]\`), t)
}`,
      solution: `package main

import (
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// Tags is stored as a JSON array in a jsonb column.
type Tags []string

// Value encodes the tags as JSON. A nil Tags is stored as [] (not NULL).
func (t Tags) Value() (driver.Value, error) {
	if t == nil {
		return []byte("[]"), nil
	}
	return json.Marshal([]string(t))
}

// Scan decodes a JSON array from []byte or string. SQL NULL gives empty tags.
func (t *Tags) Scan(src any) error {
	*t = nil
	switch v := src.(type) {
	case []byte:
		return json.Unmarshal(v, (*[]string)(t))
	case string:
		return json.Unmarshal([]byte(v), (*[]string)(t))
	case nil:
		return nil
	default:
		return fmt.Errorf("tags: cannot scan %T", src)
	}
}

var (
	_ driver.Valuer = Tags(nil)
	_ sql.Scanner   = (*Tags)(nil)
)

func main() {
	v, _ := Tags{"go", "sql"}.Value()
	fmt.Printf("%s\\n", v)
	var t Tags
	fmt.Println(t.Scan(\`["a","b"]\`), t)
}`,
      hints: [
        "Add the `encoding/json` import. `json.Marshal([]string(t))` produces the array; special-case `t == nil` first, because `json.Marshal` encodes a nil slice as `null`.",
        "Start `Scan` with `*t = nil`, then switch on `src.(type)` for `[]byte`, `string` and `nil`.",
        "`json.Unmarshal(v, (*[]string)(t))` decodes straight into the slice; unmarshalling an object into a slice returns an error by itself.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func TestValue(t *testing.T) {
	cases := []struct {
		in   Tags
		want string
	}{
		{Tags{"go", "sql"}, \`["go","sql"]\`},
		{Tags{}, \`[]\`},
		{nil, \`[]\`},
		{Tags{\`quote"d\`}, \`["quote\\"d"]\`},
	}
	for _, c := range cases {
		v, err := c.in.Value()
		if err != nil {
			t.Fatalf("%#v.Value() error: %v", c.in, err)
		}
		b, ok := v.([]byte)
		if !ok {
			t.Fatalf("%#v.Value() returned %T, want []byte", c.in, v)
		}
		if string(b) != c.want {
			t.Errorf("%#v.Value() = %s, want %s", c.in, b, c.want)
		}
	}
}

func TestScan(t *testing.T) {
	var tags Tags
	if err := tags.Scan([]byte(\`["a","b"]\`)); err != nil || !reflect.DeepEqual(tags, Tags{"a", "b"}) {
		t.Fatalf("Scan([]byte) = %v, %#v", err, tags)
	}
	if err := tags.Scan(\`["c"]\`); err != nil || !reflect.DeepEqual(tags, Tags{"c"}) {
		t.Fatalf("Scan(string) into a reused variable = %v, %#v; want [c]", err, tags)
	}
	if err := tags.Scan(nil); err != nil || len(tags) != 0 {
		t.Fatalf("Scan(nil) = %v, %#v; want no error and no tags", err, tags)
	}
	if err := tags.Scan(int64(7)); err == nil {
		t.Fatal("Scan(int64) should fail")
	}
	if err := tags.Scan([]byte(\`{"not":"an array"}\`)); err == nil {
		t.Fatal("Scan of a JSON object should fail")
	}
}` },
      expectedOutputDescription: '`TestValue` and `TestScan` pass.',
    },
  ],
  summary: [
    'Run a pinned PostgreSQL version locally (for example in Docker) and connect with a postgres:// URL.',
    'RETURNING gets generated values without a second query; ON CONFLICT gives atomic upserts.',
    'ON CONFLICT DO NOTHING ... RETURNING yields no row on conflict, so QueryRow returns sql.ErrNoRows.',
    'Prefer timestamptz, bigint or uuid keys, and jsonb only for truly variable data; map custom types with Scan and Value.',
    'EXPLAIN shows the estimated plan; EXPLAIN ANALYZE runs the statement and shows what really happened.',
  ],
  furtherReading: [
    { title: 'PostgreSQL docs: INSERT (ON CONFLICT, RETURNING)', url: 'https://www.postgresql.org/docs/current/sql-insert.html', kind: 'official' },
    { title: 'PostgreSQL docs: Using EXPLAIN', url: 'https://www.postgresql.org/docs/current/using-explain.html', kind: 'official' },
    { title: 'PostgreSQL docs: JSON types', url: 'https://www.postgresql.org/docs/current/datatype-json.html', kind: 'official' },
    { title: 'PostgreSQL docs: Date/time types', url: 'https://www.postgresql.org/docs/current/datatype-datetime.html', kind: 'official' },
    { title: 'Package database/sql: Scanner', url: 'https://pkg.go.dev/database/sql#Scanner', kind: 'package' },
  ],
  thinking: {
    model:
      'PostgreSQL can do a lot of work in one round trip that you might otherwise do in Go with several: return generated values, resolve conflicts atomically, store typed data. The habit to build is asking "can the database do this in one statement?" before writing a read-then-write in Go.',
    questions: [
      'Am I doing a read followed by a write that the database could do atomically in one statement?',
      'What type models this column exactly (timestamptz, bigint, uuid, numeric)?',
      'Is this data truly variable in shape, or am I using jsonb to avoid designing a table?',
      'What does the planner actually do with this query, and does it use the index I expect?',
      'Is the version I test against the same as production?',
    ],
    approach: [
      'Replace insert-then-select with RETURNING, and check-then-insert with ON CONFLICT.',
      'Handle the no-row case of ON CONFLICT DO NOTHING ... RETURNING as a normal outcome.',
      'Pick column types by how Go will use them, and write Scan and Value methods for custom types.',
      'Run EXPLAIN on new queries; run EXPLAIN ANALYZE on a copy of real data, wrapped in a rolled-back transaction for writes.',
      'Pin the local PostgreSQL version in Docker to match production.',
    ],
    rulesOfThumb: [
      'Use timestamptz for points in time, always.',
      'jsonb is for genuinely schemaless parts; anything you filter or join on deserves a real column.',
      'EXPLAIN ANALYZE executes the statement; never run it on a write against production data outside a transaction you roll back.',
    ],
    misconceptions: [
      {
        myth: 'ON CONFLICT DO NOTHING RETURNING id always gives me the id.',
        reality: 'On conflict no row is returned, so QueryRow gives sql.ErrNoRows; fetch the existing row separately or use DO UPDATE.',
      },
    ],
    models: ['coordination-is-expensive', 'measure-before-optimizing', 'data-outlives-code'],
  },
}
