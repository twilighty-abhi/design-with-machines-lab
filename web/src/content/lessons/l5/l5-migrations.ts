import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-migrations',
  moduleId: 'l5-m19-migrations',
  title: 'Schema migrations',
  minutes: 14,
  objectives: [
    'Explain versioned migrations and the schema_migrations bookkeeping table',
    'Embed SQL migration files in the binary with //go:embed and read them through io/fs',
    'Run migrations with goose or golang-migrate',
    'Change a live schema without downtime using expand/contract',
  ],
  skills: ['backend', 'databases', 'production'],
  intro: md(
    "Your schema changes as the application evolves: new tables, new columns, new indexes. A **migration** is one numbered, ordered change script. The database records which versions it has applied (in a table such as `schema_migrations` or `goose_db_version`), and a migrator applies the missing ones in order. Every environment, from a developer laptop to production, then reaches the same schema by the same steps.",
    "Go makes the mechanics pleasant: SQL files live in a `migrations/` directory, `//go:embed` compiles them into the binary, and the `io/fs` interface lets a migration tool read them from the embedded filesystem. One binary carries both the code and the schema it expects.",
    "The harder part is operational. During a rolling deploy, old and new versions of your code run **at the same time** against one database. Safe migrations are designed so both versions keep working, which is the expand/contract pattern.",
  ),
  analogy: md(
    "Migrations are the numbered steps of an assembly manual. A half-built bookshelf (a database at version 7) finishes correctly by following steps 8, 9 and 10, never by guessing what the final shelf should look like. Expand/contract is renovating a shop while it stays open: build the new counter next to the old one, move customers over, then remove the old counter, never both at once.",
  ),
  internals: md(
    "### Files and versions",
    fence(`migrations/
  0001_create_users.up.sql      CREATE TABLE users (...);
  0001_create_users.down.sql    DROP TABLE users;
  0002_add_name.up.sql          ALTER TABLE users ADD COLUMN name text NOT NULL DEFAULT '';
  0002_add_name.down.sql        ALTER TABLE users DROP COLUMN name;`, 'text'),
    "Versions are sequence numbers or timestamps (`20261223101500_add_name`). Timestamps avoid merge collisions on busy teams; sequence numbers are easier to read. Either way, sort **numerically** and never edit a migration that has been applied anywhere: write a new one.",
    "### Embedding",
    fence(`import "embed"

//go:embed migrations/*.sql
var migrationsFS embed.FS // implements fs.FS, fs.ReadDirFS and fs.ReadFileFS`),
    "The `//go:embed` directive (Go 1.16) must sit directly above a package-level `embed.FS`, `string` or `[]byte` variable, and its patterns are relative to the source file's directory. Because `embed.FS` satisfies `fs.FS`, migration code written against `fs.FS` works with embedded files, a real directory (`os.DirFS`) or an in-memory `fstest.MapFS` in tests.",
    "### Tools",
    fence(`// github.com/pressly/goose/v3: SQL files with -- +goose Up / -- +goose Down sections
goose.SetBaseFS(migrationsFS)
if err := goose.SetDialect("postgres"); err != nil {
	return err
}
if err := goose.Up(db, "migrations"); err != nil { // db is a *sql.DB
	return err
}

// github.com/golang-migrate/migrate/v4: separate .up.sql / .down.sql files
src, err := iofs.New(migrationsFS, "migrations") // .../migrate/v4/source/iofs
m, err := migrate.NewWithSourceInstance("iofs", src, databaseURL)
if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
	return err
}`),
    "Both tools record applied versions in a table, both have a CLI for creating and running migrations, and both can run from inside your Go program. Many teams run them as a separate deploy step (a CI job, Kubernetes Job or init container) so that exactly one process migrates, rather than every replica racing at startup.",
    "### Transactions and DDL",
    "PostgreSQL supports transactional DDL: a migration that fails halfway inside a transaction leaves no trace. Some statements can't run in a transaction, notably `CREATE INDEX CONCURRENTLY`; tools let you mark such a migration as non-transactional (goose: `-- +goose NO TRANSACTION`). Keep those migrations to a single statement so a failure is easy to reason about.",
  ),
  deepDive: md(
    "### Expand/contract (parallel change)",
    "Renaming `users.name` to `users.full_name` in one migration breaks every old instance still running during the deploy. Split it across releases:",
    "1. **Expand**: add `full_name` (nullable or with a default). Deploy code that writes **both** columns and still reads `name`.\n2. **Migrate data**: backfill `full_name` from `name` in batches (`UPDATE ... WHERE id BETWEEN $1 AND $2`), not one giant transaction that locks the table.\n3. **Switch reads**: deploy code that reads `full_name` (still writing both).\n4. **Contract**: stop writing `name`, then drop the column in a later migration.",
    "### Locks to watch in PostgreSQL",
    "- `ALTER TABLE` takes an `ACCESS EXCLUSIVE` lock. Most metadata-only changes are instant, but the lock request queues behind long-running queries and blocks everything behind it. Set `lock_timeout` (e.g. `SET lock_timeout = '5s'`) in migrations so they fail fast instead of freezing traffic.\n- `ADD COLUMN ... DEFAULT <constant>` has been instant since PostgreSQL 11; adding a `NOT NULL` constraint to an existing column scans the table.\n- Plain `CREATE INDEX` blocks writes for the whole build; use `CREATE INDEX CONCURRENTLY` on large, busy tables.",
    "### Down migrations",
    "Down migrations are useful in development and for rolling back a release whose migration was purely additive. In production, rolling **forward** with a new migration is usually safer: dropping a column that already holds new data loses it.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strconv"
	"strings"
	"testing/fstest"
)

// In a service the files live in a directory and are compiled into the binary:
//
//	//go:embed migrations/*.sql
//	var migrationsFS embed.FS
//
// embed.FS implements fs.FS, so this in-memory stand-in is interchangeable.
var migrationsFS fs.FS = fstest.MapFS{
	"migrations/0001_create_users.up.sql":   {Data: []byte("CREATE TABLE users (id bigint PRIMARY KEY, email text NOT NULL UNIQUE);")},
	"migrations/0001_create_users.down.sql": {Data: []byte("DROP TABLE users;")},
	"migrations/0002_add_name.up.sql":       {Data: []byte("ALTER TABLE users ADD COLUMN name text NOT NULL DEFAULT '';")},
	"migrations/0002_add_name.down.sql":     {Data: []byte("ALTER TABLE users DROP COLUMN name;")},
	"migrations/0010_create_posts.up.sql":   {Data: []byte("CREATE TABLE posts (id bigint PRIMARY KEY, author_id bigint NOT NULL REFERENCES users (id));")},
	"migrations/0010_create_posts.down.sql": {Data: []byte("DROP TABLE posts;")},
}

type Migration struct {
	Version int
	Name    string
	SQL     string
}

// load reads every *.up.sql file and sorts by version number.
func load(fsys fs.FS) ([]Migration, error) {
	files, err := fs.Glob(fsys, "migrations/*.up.sql")
	if err != nil {
		return nil, err
	}
	var ms []Migration
	for _, f := range files {
		num, name, _ := strings.Cut(strings.TrimSuffix(path.Base(f), ".up.sql"), "_")
		v, err := strconv.Atoi(num)
		if err != nil {
			return nil, fmt.Errorf("%s: bad version: %w", f, err)
		}
		sql, err := fs.ReadFile(fsys, f)
		if err != nil {
			return nil, err
		}
		ms = append(ms, Migration{Version: v, Name: name, SQL: string(sql)})
	}
	slices.SortFunc(ms, func(a, b Migration) int { return cmp.Compare(a.Version, b.Version) })
	return ms, nil
}

// migrate applies, in order, every migration whose version isn't recorded yet.
// A real migrator runs each one in a transaction together with
// INSERT INTO schema_migrations (version) VALUES ($1).
func migrate(ms []Migration, applied map[int]bool, exec func(string) error) error {
	n := 0
	for _, m := range ms {
		if applied[m.Version] {
			continue
		}
		if err := exec(m.SQL); err != nil {
			return fmt.Errorf("migration %04d_%s: %w", m.Version, m.Name, err)
		}
		applied[m.Version] = true
		fmt.Printf("applied %04d_%s\\n", m.Version, m.Name)
		n++
	}
	if n == 0 {
		fmt.Println("schema is up to date")
	}
	return nil
}

func main() {
	ms, err := load(migrationsFS)
	if err != nil {
		panic(err)
	}
	for _, m := range ms {
		fmt.Printf("found %04d %-12s %.30s...\\n", m.Version, m.Name, m.SQL)
	}

	applied := map[int]bool{1: true} // this database is already at version 1
	exec := func(string) error { return nil }
	migrate(ms, applied, exec)
	migrate(ms, applied, exec) // running again is a no-op
}`,
    expectedOutput: `found 0001 create_users CREATE TABLE users (id bigint ...
found 0002 add_name     ALTER TABLE users ADD COLUMN n...
found 0010 create_posts CREATE TABLE posts (id bigint ...
applied 0002_add_name
applied 0010_create_posts
schema is up to date`,
  },
  walkthrough: [
    { lines: [14, 27], text: "In a real project the `//go:embed` directive provides `migrationsFS`. Here an `fstest.MapFS` with the same layout stands in, because the playground compiles a single file. Both satisfy `fs.FS`." },
    { lines: [29, 33], text: "A migration is its version, a name for humans, and the SQL to run." },
    { lines: [35, 47], text: "`fs.Glob` finds the up-files; the version is the number before the first underscore. Using `fs.FS` rather than `os` means the same code reads embedded files, a directory or test data." },
    { lines: [48, 56], text: "Read each file's SQL, then sort by **parsed version number**, not by file name, so `10` comes after `9` even without zero padding." },
    { lines: [58, 78], text: "Apply every version not yet recorded, in order, and record it. A real migrator wraps each step in a transaction together with the `INSERT` into its version table, so a failed migration is neither half-applied nor recorded." },
    { lines: [80, 93], text: "The database is at version 1, so 2 and 10 are applied. Running again finds nothing to do: migrations are idempotent at the level of the version table." },
  ],
  mistakes: [
    {
      title: 'Editing a migration that has already run',
      wrong: `-- 0002_add_name.up.sql, edited after it was applied in staging and production
ALTER TABLE users ADD COLUMN name text NOT NULL DEFAULT '' CHECK (name <> '');`,
      right: `-- 0003_check_name.up.sql
ALTER TABLE users ADD CONSTRAINT users_name_check CHECK (name <> '');`,
      explanation: "Databases that already ran version 2 never see the edit, while new environments do, so schemas silently diverge. Applied migrations are immutable history; every change is a new version.",
    },
    {
      title: 'Renaming or dropping a column in one step during a rolling deploy',
      wrong: `ALTER TABLE users RENAME COLUMN name TO full_name;`,
      right: `-- release 1: ALTER TABLE users ADD COLUMN full_name text;  (code writes both)
-- backfill full_name in batches
-- release 2: code reads full_name
-- release 3: ALTER TABLE users DROP COLUMN name;`,
      explanation: "Old instances still query `name` until the deploy finishes and fail with `column \"name\" does not exist`. Expand first, migrate data, switch code, contract last.",
    },
    {
      title: 'Sorting migration files as strings',
      wrong: `files, _ := fs.Glob(fsys, "migrations/*.up.sql")
for _, f := range files { // "10_x" sorts before "9_y"
	apply(f)
}`,
      right: `// parse the numeric version from each name, then
slices.SortFunc(ms, func(a, b Migration) int { return cmp.Compare(a.Version, b.Version) })`,
      explanation: "`fs.Glob` and `fs.ReadDir` return names in lexical order. Without zero padding, version 10 runs before version 9, possibly before the table it alters exists. Parse versions and sort numerically (or zero-pad consistently).",
    },
    {
      title: 'Building a big index without CONCURRENTLY',
      wrong: `CREATE INDEX posts_author_id_idx ON posts (author_id);`,
      right: `-- +goose NO TRANSACTION
CREATE INDEX CONCURRENTLY posts_author_id_idx ON posts (author_id);`,
      explanation: "A plain `CREATE INDEX` blocks inserts, updates and deletes on the table until it finishes, which can take minutes on a large table. `CONCURRENTLY` avoids that but can't run inside a transaction, so mark the migration accordingly.",
    },
  ],
  bestPractices: [
    "Keep migrations as numbered SQL files, embed them with `//go:embed`, and treat applied ones as immutable.",
    "Write migration code against `fs.FS` so embedded files, directories and `fstest.MapFS` are interchangeable.",
    "Run migrations exactly once per deploy (a dedicated step or job), with `lock_timeout` set.",
    "Make every migration compatible with the code version before and after it: expand, migrate data, switch, contract.",
    "Use `CREATE INDEX CONCURRENTLY` on large tables and backfill data in batches.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why can migration code that accepts an `fs.FS` read files compiled in with `//go:embed`?',
      options: [
        'The go command copies embedded files to a temp directory at startup',
        'embed.FS implements the fs.FS interface',
        'fs.FS is an alias for embed.FS',
        'It can\'t; embedded files need the embed package\'s own functions',
      ],
      answer: 1,
      explanation: "`embed.FS` has `Open`, `ReadDir` and `ReadFile` methods, so it satisfies `fs.FS` (and `fs.ReadDirFS`, `fs.ReadFileFS`). The same code works with `os.DirFS` and `fstest.MapFS`.",
    },
    {
      kind: 'mcq',
      prompt: 'You must rename `orders.total` to `orders.total_cents` with no downtime during rolling deploys. What is the first step?',
      options: [
        '`ALTER TABLE orders RENAME COLUMN total TO total_cents`',
        'Add `total_cents`, and deploy code that writes both columns while still reading `total`',
        'Drop `total` and recreate it',
        'Stop all instances, then rename',
      ],
      answer: 1,
      explanation: "Expand first: old and new code must both work while instances are replaced. Backfill, switch reads, then drop the old column in a later release.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"io/fs"
	"testing/fstest"
)

func main() {
	fsys := fstest.MapFS{
		"m/9_add_index.up.sql":  {},
		"m/10_add_posts.up.sql": {},
		"m/2_add_name.up.sql":   {},
	}
	names, _ := fs.Glob(fsys, "m/*.up.sql")
	fmt.Println(names)
}`,
      answer: `[m/10_add_posts.up.sql m/2_add_name.up.sql m/9_add_index.up.sql]`,
      explanation: "`fs.Glob` returns names in lexical (string) order, so `10_...` sorts before `2_...` and `9_...`. A migrator must parse version numbers and sort numerically, or the files must be zero-padded.",
    },
  ],
  exercises: [
    {
      id: 'l5-migrations-ex1',
      title: 'Find pending migrations',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Pending(fsys, dir, applied)`, the planning half of a migrator. It reads `dir` and returns the up-migrations not in `applied`, sorted by version **number**:",
        "- consider only files ending in `.up.sql`; their names look like `<version>_<name>.up.sql`;\n- return an error for a malformed name (no `_`, a version that isn't a positive integer, or an empty name) and for two up-files with the same version (e.g. `0003_a.up.sql` and `3_b.up.sql`);\n- fill `Version`, `Name` and `File` (the base file name).",
      ),
      starter: `package main

import (
	"fmt"
	"io/fs"
	"testing/fstest"
)

type Migration struct {
	Version int
	Name    string
	File    string // file name within dir, e.g. "0002_add_name.up.sql"
}

// Pending returns the "up" migrations in dir that are not in applied, sorted
// by version number. File names look like "<version>_<name>.up.sql"; files
// that don't end in ".up.sql" are ignored. It returns an error for a
// malformed name (no "_", non-numeric or non-positive version, empty name)
// and for two up-files with the same version.
func Pending(fsys fs.FS, dir string, applied map[int]bool) ([]Migration, error) {
	entries, err := fs.ReadDir(fsys, dir)
	if err != nil {
		return nil, err
	}
	var out []Migration
	for _, e := range entries {
		// TODO: skip non-.up.sql files, parse "<version>_<name>", validate,
		// detect duplicate versions, skip applied ones.
		out = append(out, Migration{File: e.Name()})
	}
	// TODO: sort by version number (fs.ReadDir sorts by file name, and
	// "10_..." comes before "9_..." as a string).
	return out, nil
}

func main() {
	fsys := fstest.MapFS{
		"migrations/9_add_index.up.sql":    {},
		"migrations/10_add_posts.up.sql":   {},
		"migrations/10_add_posts.down.sql": {},
		"migrations/1_init.up.sql":         {},
	}
	ms, err := Pending(fsys, "migrations", map[int]bool{1: true})
	fmt.Println(ms, err)
}`,
      solution: `package main

import (
	"cmp"
	"fmt"
	"io/fs"
	"slices"
	"strconv"
	"strings"
	"testing/fstest"
)

type Migration struct {
	Version int
	Name    string
	File    string // file name within dir, e.g. "0002_add_name.up.sql"
}

// Pending returns the "up" migrations in dir that are not in applied, sorted
// by version number. File names look like "<version>_<name>.up.sql"; files
// that don't end in ".up.sql" are ignored. It returns an error for a
// malformed name (no "_", non-numeric or non-positive version, empty name)
// and for two up-files with the same version.
func Pending(fsys fs.FS, dir string, applied map[int]bool) ([]Migration, error) {
	entries, err := fs.ReadDir(fsys, dir)
	if err != nil {
		return nil, err
	}
	seen := map[int]string{}
	var out []Migration
	for _, e := range entries {
		file := e.Name()
		if e.IsDir() || !strings.HasSuffix(file, ".up.sql") {
			continue
		}
		num, name, ok := strings.Cut(strings.TrimSuffix(file, ".up.sql"), "_")
		v, err := strconv.Atoi(num)
		if !ok || err != nil || v <= 0 || name == "" {
			return nil, fmt.Errorf("malformed migration name %q", file)
		}
		if prev, dup := seen[v]; dup {
			return nil, fmt.Errorf("duplicate version %d: %s and %s", v, prev, file)
		}
		seen[v] = file
		if !applied[v] {
			out = append(out, Migration{Version: v, Name: name, File: file})
		}
	}
	slices.SortFunc(out, func(a, b Migration) int { return cmp.Compare(a.Version, b.Version) })
	return out, nil
}

func main() {
	fsys := fstest.MapFS{
		"migrations/9_add_index.up.sql":    {},
		"migrations/10_add_posts.up.sql":   {},
		"migrations/10_add_posts.down.sql": {},
		"migrations/1_init.up.sql":         {},
	}
	ms, err := Pending(fsys, "migrations", map[int]bool{1: true})
	fmt.Println(ms, err)
}`,
      hints: [
        "`strings.HasSuffix`, `strings.TrimSuffix` and `strings.Cut(base, \"_\")` split the name; `strconv.Atoi` parses the version.",
        "Keep a `map[int]string` of versions seen so far to detect duplicates (check before skipping applied ones).",
        "`slices.SortFunc(out, func(a, b Migration) int { return cmp.Compare(a.Version, b.Version) })` sorts numerically.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
	"testing/fstest"
)

func TestPendingSortsNumerically(t *testing.T) {
	fsys := fstest.MapFS{
		"migrations/1_init.up.sql":         {},
		"migrations/1_init.down.sql":       {},
		"migrations/2_add_name.up.sql":     {},
		"migrations/9_add_index.up.sql":    {},
		"migrations/10_add_posts.up.sql":   {},
		"migrations/10_add_posts.down.sql": {},
		"migrations/README.md":             {},
	}
	got, err := Pending(fsys, "migrations", map[int]bool{1: true})
	if err != nil {
		t.Fatal(err)
	}
	want := []Migration{
		{Version: 2, Name: "add_name", File: "2_add_name.up.sql"},
		{Version: 9, Name: "add_index", File: "9_add_index.up.sql"},
		{Version: 10, Name: "add_posts", File: "10_add_posts.up.sql"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\\nwant %+v", got, want)
	}
}

func TestPendingNothingToDo(t *testing.T) {
	fsys := fstest.MapFS{"migrations/0001_init.up.sql": {}}
	got, err := Pending(fsys, "migrations", map[int]bool{1: true})
	if err != nil || len(got) != 0 {
		t.Fatalf("got (%v, %v), want no pending migrations", got, err)
	}
}

func TestPendingRejectsBadInput(t *testing.T) {
	cases := map[string]fstest.MapFS{
		"duplicate version": {"m/0003_a.up.sql": {}, "m/3_b.up.sql": {}},
		"no underscore":     {"m/0003.up.sql": {}},
		"not a number":      {"m/v3_add.up.sql": {}},
		"empty name":        {"m/0003_.up.sql": {}},
		"zero version":      {"m/0_init.up.sql": {}},
	}
	for name, fsys := range cases {
		if got, err := Pending(fsys, "m", map[int]bool{}); err == nil {
			t.Errorf("%s: got %v and no error", name, got)
		}
	}
}` },
      expectedOutputDescription: 'All three tests pass: numeric ordering, nothing pending, and malformed input rejected.',
    },
  ],
  summary: [
    'Migrations are numbered, immutable change scripts; the database records which versions it has applied.',
    'Embed migration files with //go:embed and read them through fs.FS (embed.FS, os.DirFS and fstest.MapFS all work).',
    'goose and golang-migrate run embedded SQL migrations against a *sql.DB or database URL.',
    'Sort versions numerically and never edit an applied migration.',
    'Use expand/contract, batched backfills, lock_timeout and CREATE INDEX CONCURRENTLY for zero-downtime changes.',
  ],
  furtherReading: [
    { title: 'Package embed', url: 'https://pkg.go.dev/embed', kind: 'package' },
    { title: 'Package io/fs', url: 'https://pkg.go.dev/io/fs', kind: 'package' },
    { title: 'goose (github.com/pressly/goose)', url: 'https://github.com/pressly/goose', kind: 'repo' },
    { title: 'golang-migrate (github.com/golang-migrate/migrate)', url: 'https://github.com/golang-migrate/migrate', kind: 'repo' },
    { title: 'Martin Fowler: Parallel Change (expand/contract)', url: 'https://martinfowler.com/bliki/ParallelChange.html', kind: 'blog' },
  ],
  glossary: ['embed-directive', 'interface', 'sd-schema-migration', 'sd-expand-contract', 'fs-fs'],
  thinking: {
    model:
      'A migration is a change to data that will outlive every version of your code, applied while old and new code run side by side. Think of each schema change as a sequence of steps where every intermediate state must work for both versions.',
    questions: [
      'During the rollout, which versions of the code will run against this schema at once?',
      'Will this statement take a lock that blocks reads or writes, and for how long?',
      'Can this step be undone, or is it a one-way door (dropping data)?',
      'Has this migration already run anywhere? If so, it must not be edited.',
      'How long will the backfill take on production-sized tables?',
    ],
    approach: [
      'Split breaking changes into expand (add new, keep old), migrate (backfill, dual write), contract (remove old).',
      'Ship each step separately and make sure both the old and new code work at every step.',
      'Set lock_timeout, build big indexes CONCURRENTLY, and backfill in batches.',
      'Embed migrations in the binary and run them as one controlled step in the deploy, not from every replica at once.',
      'Rehearse on a copy of production data and time it.',
    ],
    rulesOfThumb: [
      'Never edit an applied migration; write a new one.',
      'Rename equals add, copy, switch, drop, spread across releases.',
      'Down migrations rarely restore lost data; plan rollback as a forward fix.',
    ],
    misconceptions: [
      {
        myth: 'A migration is fast if the SQL is short.',
        reality: 'A one-line ALTER can rewrite a table or wait for a lock and block every query behind it.',
      },
    ],
    models: ['data-outlives-code', 'reversible-decisions', 'blast-radius'],
  },
}
