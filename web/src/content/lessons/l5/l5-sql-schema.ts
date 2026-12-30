import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-sql-schema',
  moduleId: 'l5-m13-sql',
  title: 'Schema design and constraints',
  minutes: 16,
  objectives: [
    'Design tables with primary keys, foreign keys and sensible column types',
    'Use NOT NULL, UNIQUE, CHECK and foreign-key actions to make invalid data impossible',
    'Choose indexes from the queries you actually run, including composite indexes',
    'Map constraint violations (SQLSTATE class 23) to domain errors in Go',
  ],
  skills: ['backend', 'databases'],
  intro: md(
    "A relational schema is a set of **tables** (rows with typed columns) plus **constraints** the database enforces on every write. Go structs describe the shape of your data inside one process; the schema describes it for every process, script and admin console that will ever touch the database.",
    "That is why constraints matter more than application checks. Your Go code validates input, but a second service, a migration or a hurried `UPDATE` in production doesn't run that code. `NOT NULL`, `UNIQUE`, `CHECK` and foreign keys are checked inside the database, atomically, even under concurrency. Two simultaneous sign-ups with the same email can both pass a Go \"is it taken?\" check, but only one can pass a unique index.",
    "This lesson uses PostgreSQL syntax, the default choice for Go backends. Indexes are the other half of schema design: they don't change *what* data is valid, only how fast queries find it, and they should be chosen from the queries you run.",
  ),
  analogy: md(
    "Constraints are the shape of the slots in a sorting machine: a letter that doesn't fit simply can't go in, whoever is posting it. Application validation is a friendly clerk at the counter who catches most mistakes and explains them nicely. You want both, but only the slots work when the clerk is on a break. An index is the alphabetical tab strip on a filing cabinet: it doesn't change what's in the drawers, it just means you stop opening every one.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'index-btree' } },
    caption: md(
      "Primary keys, unique constraints and ordinary indexes in PostgreSQL are all B-tree indexes by default. Insert keys and watch nodes split; search and count the nodes visited. A lookup costs one node per level, so even millions of rows need only a few page reads. This is a simulation with tiny nodes; real pages hold hundreds of keys.",
    ),
  },
  internals: md(
    "### A schema for users and posts",
    fence(`CREATE TABLE users (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text NOT NULL UNIQUE,
    name       text NOT NULL CHECK (name <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE posts (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id  bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      text NOT NULL,
    published  boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- "the latest posts by this author" is the hot query:
CREATE INDEX posts_author_created_idx ON posts (author_id, created_at DESC);`, 'sql'),
    "### Keys",
    "- **Primary key**: unique, not null, one per table. A `bigint` identity column is a solid default; UUIDs suit IDs generated outside the database or exposed publicly. Never use mutable business data (an email) as the primary key.\n- **Foreign key** (`REFERENCES users (id)`): every `posts.author_id` must exist in `users`. The `ON DELETE` action says what happens when the user is deleted: `NO ACTION`/`RESTRICT` (the default family: refuse), `CASCADE` (delete the posts too) or `SET NULL`.\n- **Many-to-many** relationships use a join table whose primary key is the pair: `post_tags (post_id, tag_id, PRIMARY KEY (post_id, tag_id))`.",
    "### Constraints",
    "- `NOT NULL` on nearly every column. Each nullable column forces `sql.Null[T]` or pointers on the Go side and three-valued logic in SQL (`NULL = NULL` is not true).\n- `UNIQUE` creates a unique B-tree index. For case-insensitive emails use a unique expression index: `CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email))`.\n- `CHECK (price_cents >= 0)` encodes simple invariants. Keep complex business rules in Go.",
    "PostgreSQL names unnamed constraints predictably: `users_pkey`, `users_email_key`, `users_name_check`, `posts_author_id_fkey`. A violation fails the statement with a **SQLSTATE** code: `23502` not_null_violation, `23503` foreign_key_violation, `23505` unique_violation, `23514` check_violation. With pgx you read them from `*pgconn.PgError` (`Code` and `ConstraintName` fields) using `errors.As`.",
    "### Indexes",
    "PostgreSQL automatically indexes primary keys and unique constraints, but **not** foreign-key columns on the referencing side: index `posts.author_id` yourself, or every \"posts by author\" query and every cascading delete scans the table. A composite index on `(a, b)` serves queries filtering on `a`, or on `a` and `b`, and can return rows already ordered by `b` within `a`; it is a poor fit for a filter on `b` alone (the leftmost-prefix rule; PostgreSQL 18's B-tree skip scan can sometimes use it when `a` has few distinct values, but don't design around that). Every index slows writes and takes space, so add them for real queries, not speculatively.",
    "### Types that map cleanly to Go",
    "`bigint` → `int64`, `text` → `string`, `boolean` → `bool`, `timestamptz` → `time.Time`, `numeric` → a string or decimal type (never `float64` for money; prefer integer cents), `jsonb` → `[]byte` or a type with `Scan`/`Value` methods. `text` with a `CHECK (length(x) <= n)` is usually preferable to `varchar(n)` in PostgreSQL.",
  ),
  deepDive: md(
    "### Normalization, briefly",
    "Store each fact once. If posts copied the author's name into a `author_name` column, renaming a user would require updating every post, and a missed update leaves the data contradicting itself. Normalize first (author name lives in `users`, posts reference it by ID), then denormalize deliberately where a measured read path needs it, and decide how the copy is kept in sync.",
    "### Deferred constraints and race-free checks",
    "Constraints are checked immediately by default; a non-deferrable `UNIQUE` or primary key is even checked row by row, so `UPDATE items SET position = position + 1` can fail halfway through on a duplicate. `DEFERRABLE INITIALLY DEFERRED` postpones a foreign-key or unique check to commit time, which is useful when swapping two rows' unique positions inside one transaction. And the unique index is what makes \"check then insert\" safe: write the `INSERT`, and treat `23505` as \"already taken\" instead of running a `SELECT` first.",
    "### Soft deletes",
    "A `deleted_at timestamptz` column keeps history but infects every query with `WHERE deleted_at IS NULL` and breaks naive unique constraints (a deleted user still \"owns\" their email). Partial indexes help: `CREATE UNIQUE INDEX ... ON users (lower(email)) WHERE deleted_at IS NULL`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// PgError mirrors the fields of *pgconn.PgError (github.com/jackc/pgx/v5/pgconn)
// that matter here, so this program runs without a database.
type PgError struct {
	Code           string // SQLSTATE, e.g. "23505"
	ConstraintName string
	Message        string
}

func (e *PgError) Error() string { return e.Message + " (SQLSTATE " + e.Code + ")" }

// SQLSTATE codes for integrity constraint violations (class 23).
const (
	notNullViolation    = "23502"
	foreignKeyViolation = "23503"
	uniqueViolation     = "23505"
	checkViolation      = "23514"
)

var (
	ErrEmailTaken   = errors.New("email already registered")
	ErrNoSuchAuthor = errors.New("author does not exist")
	ErrInvalid      = errors.New("invalid input")
)

// mapConstraint turns database constraint violations into domain errors.
// The schema is the last line of defense; these errors reach the API as 409 or 422.
func mapConstraint(err error) error {
	var pg *PgError
	if !errors.As(err, &pg) {
		return err
	}
	switch {
	case pg.Code == uniqueViolation && pg.ConstraintName == "users_email_key":
		return ErrEmailTaken
	case pg.Code == foreignKeyViolation && pg.ConstraintName == "posts_author_id_fkey":
		return ErrNoSuchAuthor
	case pg.Code == checkViolation, pg.Code == notNullViolation:
		return fmt.Errorf("%w: %s", ErrInvalid, pg.ConstraintName)
	}
	return err
}

func main() {
	// Errors as the driver would return them, wrapped by a repository.
	errs := []error{
		fmt.Errorf("insert user: %w", &PgError{uniqueViolation, "users_email_key",
			\`duplicate key value violates unique constraint "users_email_key"\`}),
		fmt.Errorf("insert post: %w", &PgError{foreignKeyViolation, "posts_author_id_fkey",
			\`insert or update on table "posts" violates foreign key constraint "posts_author_id_fkey"\`}),
		fmt.Errorf("insert user: %w", &PgError{checkViolation, "users_name_check",
			\`new row for relation "users" violates check constraint "users_name_check"\`}),
		errors.New("connection refused"),
	}
	for _, err := range errs {
		mapped := mapConstraint(err)
		fmt.Printf("%-32v | email taken: %t\\n", mapped, errors.Is(mapped, ErrEmailTaken))
	}
}`,
    expectedOutput: `email already registered         | email taken: true
author does not exist            | email taken: false
invalid input: users_name_check  | email taken: false
connection refused               | email taken: false`,
  },
  walkthrough: [
    { lines: [8, 16], text: "With pgx, a failed statement returns a `*pgconn.PgError`. This stand-in has the same `Code` and `ConstraintName` fields so the program runs without PostgreSQL." },
    { lines: [18, 24], text: "SQLSTATE class 23 covers integrity constraint violations. These four codes are the ones a typical API needs to recognise." },
    { lines: [26, 30], text: "Domain errors are what the rest of the application understands. Handlers map `ErrEmailTaken` to 409 Conflict and `ErrInvalid` to 422, without knowing anything about SQL." },
    { lines: [34, 38], text: "`errors.As` finds the `*PgError` even though the repository wrapped it with `%w`. Anything that isn't a database error passes through unchanged." },
    { lines: [39, 48], text: "Match on code **and** constraint name: a unique violation on `users_email_key` means \"email taken\", while one on some other index means something else entirely. Naming constraints explicitly in migrations makes this mapping stable." },
    { lines: [50, 65], text: "Errors shaped like the ones PostgreSQL returns, each wrapped as a repository would. Only the first maps to `ErrEmailTaken`; the network error is left alone for the caller to treat as a 500." },
  ],
  mistakes: [
    {
      title: 'Check-then-insert instead of a unique constraint',
      wrong: `var exists bool
db.QueryRowContext(ctx, \`SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)\`, email).Scan(&exists)
if !exists {
	db.ExecContext(ctx, \`INSERT INTO users (email, name) VALUES ($1, $2)\`, email, name)
}`,
      right: `_, err := db.ExecContext(ctx, \`INSERT INTO users (email, name) VALUES ($1, $2)\`, email, name)
if err := mapConstraint(err); errors.Is(err, ErrEmailTaken) {
	// 409 Conflict
}`,
      explanation: "Two concurrent requests can both see `exists == false` and both insert. Without a `UNIQUE` constraint you now have duplicate accounts; with one, the second insert fails with SQLSTATE 23505. Rely on the constraint and map its error.",
    },
    {
      title: 'Forgetting to index foreign-key columns',
      wrong: `CREATE TABLE posts (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id bigint NOT NULL REFERENCES users (id)
);
-- no index on author_id`,
      right: `CREATE INDEX posts_author_id_idx ON posts (author_id);`,
      explanation: "PostgreSQL indexes the referenced primary key but not the referencing column. `WHERE author_id = $1` and every `DELETE FROM users` (which must check or cascade to posts) then scan the whole `posts` table.",
    },
    {
      title: 'Nullable columns by default',
      wrong: `CREATE TABLE users (
    id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text,
    name  text
);`,
      right: `CREATE TABLE users (
    id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE,
    name  text NOT NULL
);`,
      explanation: "Columns are nullable unless declared otherwise. Every nullable column needs `sql.Null[string]` (or a pointer) when scanning, or `Scan` fails with `converting NULL to string is unsupported`. Make `NOT NULL` the default and allow NULL only when \"unknown\" is a real state.",
    },
    {
      title: 'Storing money as a float',
      wrong: `price double precision NOT NULL`,
      right: `price_cents bigint NOT NULL CHECK (price_cents >= 0)`,
      explanation: "Binary floating point can't represent 0.10 exactly, so sums drift. Store integer minor units (cents) in a `bigint`, or use `numeric` and a decimal type in Go.",
    },
  ],
  bestPractices: [
    "Declare columns `NOT NULL` unless NULL means something real, and encode invariants with `UNIQUE`, `CHECK` and foreign keys.",
    "Use a surrogate `bigint` identity (or UUID) primary key; never a mutable business value like email.",
    "Index foreign-key columns and the exact filter-plus-sort combinations of your hot queries; skip speculative indexes.",
    "Name constraints explicitly in migrations and map their SQLSTATE codes to domain errors in one place.",
    "Let the database enforce uniqueness instead of check-then-insert, which races under concurrency.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Your hot query is `SELECT * FROM posts WHERE author_id = $1 ORDER BY created_at DESC LIMIT 20`. Which index serves it best?',
      options: [
        '`CREATE INDEX ON posts (created_at)`',
        '`CREATE INDEX ON posts (author_id, created_at DESC)`',
        '`CREATE INDEX ON posts (created_at, author_id)`',
        'None: the primary key index already covers it',
      ],
      answer: 1,
      explanation: "With `(author_id, created_at DESC)` the database jumps to that author's entries, which are already ordered newest first, and stops after 20. `(created_at, author_id)` puts the wrong column first (leftmost-prefix rule).",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about PostgreSQL indexes is true?',
      options: [
        'Foreign-key columns are indexed automatically',
        'Primary keys and UNIQUE constraints get an index automatically; foreign-key columns do not',
        'Every column is indexed automatically',
        'Indexes speed up both reads and writes',
      ],
      answer: 1,
      explanation: "PostgreSQL creates a unique B-tree index for each primary key and unique constraint, because it needs one to enforce them. It does not index referencing foreign-key columns. Indexes cost write time and space.",
    },
    {
      kind: 'findbug',
      prompt: 'Comments must be deleted with their post, and every comment needs an author. Click the line that breaks one of these rules.',
      code: `CREATE TABLE comments (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id    bigint NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    author_id  bigint REFERENCES users (id),
    body       text NOT NULL CHECK (body <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);`,
      bugLines: [4],
      explanation: "`author_id` lacks `NOT NULL`, so a comment with no author is valid. A foreign key only checks non-NULL values; NULL passes. Add `NOT NULL`.",
    },
    {
      kind: 'mcq',
      prompt: 'An insert fails with SQLSTATE `23505` on constraint `users_email_key`. What should a sign-up API return?',
      options: ['500 Internal Server Error', '409 Conflict (email already registered)', '404 Not Found', 'Retry the insert until it succeeds'],
      answer: 1,
      explanation: "23505 is unique_violation: the email exists. That is a client-visible conflict, not a server bug, and retrying won't help. Map it to a domain error and then to 409.",
    },
  ],
  exercises: [
    {
      id: 'l5-sql-schema-ex1',
      title: 'Enforce constraints in an in-memory model',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "To see exactly what the lesson's constraints guarantee, implement them for an in-memory model of the `users` and `posts` tables:",
        "- `InsertUser`: `ErrCheckViolation` for an empty name; `ErrUniqueViolation` if another user has the same email **ignoring case** (the `byEmail` map is the unique index on `lower(email)`). Failed inserts must not add rows.\n- `InsertPost`: `ErrFKViolation` if the author doesn't exist.\n- `DeleteUser`: like `ON DELETE CASCADE`, remove the user's posts too, and free their email in the index.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

var (
	ErrUniqueViolation = errors.New("unique violation")
	ErrFKViolation     = errors.New("foreign key violation")
	ErrCheckViolation  = errors.New("check violation")
)

type User struct {
	ID    int64
	Email string
	Name  string
}

type Post struct {
	ID       int64
	AuthorID int64
	Title    string
}

// DB models two tables and the constraints from the lesson's schema:
//
//	users.name   CHECK (name <> '')
//	users.email  UNIQUE on lower(email)
//	posts.author_id REFERENCES users (id) ON DELETE CASCADE
type DB struct {
	lastID  int64
	users   map[int64]User
	byEmail map[string]int64 // the unique index: lower(email) -> user id
	posts   map[int64]Post
}

func NewDB() *DB {
	return &DB{users: map[int64]User{}, byEmail: map[string]int64{}, posts: map[int64]Post{}}
}

func (db *DB) InsertUser(email, name string) (int64, error) {
	// TODO: enforce CHECK (name <> '') and UNIQUE lower(email).
	db.lastID++
	db.users[db.lastID] = User{ID: db.lastID, Email: email, Name: name}
	return db.lastID, nil
}

func (db *DB) InsertPost(authorID int64, title string) (int64, error) {
	// TODO: enforce the foreign key: the author must exist.
	db.lastID++
	db.posts[db.lastID] = Post{ID: db.lastID, AuthorID: authorID, Title: title}
	return db.lastID, nil
}

// DeleteUser deletes the user and, like ON DELETE CASCADE, their posts.
func (db *DB) DeleteUser(id int64) {
	// TODO: also free the email in byEmail and delete the user's posts.
	delete(db.users, id)
}

func main() {
	db := NewDB()
	ada, _ := db.InsertUser("ada@example.com", "Ada")
	_, err := db.InsertUser("ADA@example.com", "Ada again")
	fmt.Println(err)
	_, err = db.InsertPost(999, "orphan")
	fmt.Println(err)
	db.InsertPost(ada, "hello")
	db.DeleteUser(ada)
	fmt.Println(len(db.posts))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strings"
)

var (
	ErrUniqueViolation = errors.New("unique violation")
	ErrFKViolation     = errors.New("foreign key violation")
	ErrCheckViolation  = errors.New("check violation")
)

type User struct {
	ID    int64
	Email string
	Name  string
}

type Post struct {
	ID       int64
	AuthorID int64
	Title    string
}

// DB models two tables and the constraints from the lesson's schema:
//
//	users.name   CHECK (name <> '')
//	users.email  UNIQUE on lower(email)
//	posts.author_id REFERENCES users (id) ON DELETE CASCADE
type DB struct {
	lastID  int64
	users   map[int64]User
	byEmail map[string]int64 // the unique index: lower(email) -> user id
	posts   map[int64]Post
}

func NewDB() *DB {
	return &DB{users: map[int64]User{}, byEmail: map[string]int64{}, posts: map[int64]Post{}}
}

func (db *DB) InsertUser(email, name string) (int64, error) {
	if name == "" {
		return 0, ErrCheckViolation
	}
	key := strings.ToLower(email)
	if _, taken := db.byEmail[key]; taken {
		return 0, ErrUniqueViolation
	}
	db.lastID++
	db.users[db.lastID] = User{ID: db.lastID, Email: email, Name: name}
	db.byEmail[key] = db.lastID
	return db.lastID, nil
}

func (db *DB) InsertPost(authorID int64, title string) (int64, error) {
	if _, ok := db.users[authorID]; !ok {
		return 0, ErrFKViolation
	}
	db.lastID++
	db.posts[db.lastID] = Post{ID: db.lastID, AuthorID: authorID, Title: title}
	return db.lastID, nil
}

// DeleteUser deletes the user and, like ON DELETE CASCADE, their posts.
func (db *DB) DeleteUser(id int64) {
	u, ok := db.users[id]
	if !ok {
		return
	}
	delete(db.users, id)
	delete(db.byEmail, strings.ToLower(u.Email))
	for pid, p := range db.posts {
		if p.AuthorID == id {
			delete(db.posts, pid)
		}
	}
}

func main() {
	db := NewDB()
	ada, _ := db.InsertUser("ada@example.com", "Ada")
	_, err := db.InsertUser("ADA@example.com", "Ada again")
	fmt.Println(err)
	_, err = db.InsertPost(999, "orphan")
	fmt.Println(err)
	db.InsertPost(ada, "hello")
	db.DeleteUser(ada)
	fmt.Println(len(db.posts))
}`,
      hints: [
        "Normalize with `strings.ToLower(email)` for both the lookup and the index entry (add the `strings` import).",
        "Do all checks **before** incrementing `lastID` and writing to the maps.",
        "In `DeleteUser`, look the user up first so you know which email key to delete, then loop over `db.posts`; deleting from a map while ranging over it is allowed in Go.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestCheckAndUnique(t *testing.T) {
	db := NewDB()
	if _, err := db.InsertUser("x@example.com", ""); !errors.Is(err, ErrCheckViolation) {
		t.Fatalf("empty name: err = %v, want ErrCheckViolation", err)
	}
	id, err := db.InsertUser("Ada@Example.com", "Ada")
	if err != nil || id == 0 {
		t.Fatalf("first insert: (%d, %v)", id, err)
	}
	if _, err := db.InsertUser("ada@example.COM", "Imposter"); !errors.Is(err, ErrUniqueViolation) {
		t.Fatalf("same email, different case: err = %v, want ErrUniqueViolation", err)
	}
	if len(db.users) != 1 {
		t.Fatalf("failed inserts must not add rows: %d users", len(db.users))
	}
	if _, err := db.InsertUser("grace@example.com", "Grace"); err != nil {
		t.Fatalf("different email: %v", err)
	}
}

func TestForeignKeyAndCascade(t *testing.T) {
	db := NewDB()
	ada, _ := db.InsertUser("ada@example.com", "Ada")
	grace, _ := db.InsertUser("grace@example.com", "Grace")
	if _, err := db.InsertPost(12345, "orphan"); !errors.Is(err, ErrFKViolation) {
		t.Fatalf("missing author: err = %v, want ErrFKViolation", err)
	}
	if len(db.posts) != 0 {
		t.Fatal("a failed insert must not add a post")
	}
	db.InsertPost(ada, "a1")
	db.InsertPost(ada, "a2")
	g1, _ := db.InsertPost(grace, "g1")

	db.DeleteUser(ada)
	if len(db.posts) != 1 {
		t.Fatalf("after deleting ada: %d posts, want 1 (cascade)", len(db.posts))
	}
	if _, ok := db.posts[g1]; !ok {
		t.Fatal("grace's post was deleted")
	}
	if _, err := db.InsertPost(ada, "late"); !errors.Is(err, ErrFKViolation) {
		t.Fatalf("post for deleted user: err = %v, want ErrFKViolation", err)
	}
	if _, err := db.InsertUser("ADA@example.com", "Ada 2"); err != nil {
		t.Fatalf("email should be free again after delete: %v", err)
	}
}` },
      expectedOutputDescription: '`TestCheckAndUnique` and `TestForeignKeyAndCascade` pass.',
    },
  ],
  summary: [
    'The schema is the one contract every writer must obey; constraints are checked by the database on every statement, even under concurrency.',
    'Use surrogate primary keys, NOT NULL by default, UNIQUE and CHECK for invariants, and foreign keys with an explicit ON DELETE action.',
    'PostgreSQL indexes primary keys and unique constraints automatically, but not foreign-key columns.',
    'Pick composite indexes from real queries; column order matters (leftmost-prefix rule).',
    'Map SQLSTATE 23xxx violations to domain errors with errors.As, matching code and constraint name.',
  ],
  furtherReading: [
    { title: 'PostgreSQL docs: Constraints', url: 'https://www.postgresql.org/docs/current/ddl-constraints.html', kind: 'official' },
    { title: 'PostgreSQL docs: Indexes', url: 'https://www.postgresql.org/docs/current/indexes.html', kind: 'official' },
    { title: 'PostgreSQL docs: Error codes (SQLSTATE)', url: 'https://www.postgresql.org/docs/current/errcodes-appendix.html', kind: 'official' },
    { title: 'Use The Index, Luke: a guide to SQL indexing', url: 'https://use-the-index-luke.com/', kind: 'book' },
  ],
  glossary: ['errors-as', 'sentinel-error', 'sd-normalization', 'sd-b-tree', 'sql-null'],
  thinking: {
    model:
      'The schema is the only rule every writer must obey: every service, script, migration and person with psql. Put an invariant into a constraint and the database enforces it on every statement, under every race, forever.',
    questions: [
      'What must always be true about this data, regardless of which code writes it?',
      'Can this column ever legitimately be unknown, or should it be NOT NULL?',
      'What should happen to children when a parent row is deleted?',
      'Which queries will run against this table most often, and which index serves each?',
      'How will a constraint violation surface in Go, and what should the user see?',
    ],
    approach: [
      'List the invariants in plain words (unique email, positive quantity, order belongs to a user).',
      'Turn each into a constraint: NOT NULL, UNIQUE, CHECK, FOREIGN KEY with an explicit ON DELETE.',
      'Choose exact types (integer cents or numeric for money, timestamptz for times).',
      'Write down the top queries and add indexes for them, including foreign-key columns.',
      'Map SQLSTATE 23xxx codes and constraint names to domain errors in the repository.',
    ],
    rulesOfThumb: [
      'NOT NULL by default; allow NULL only when unknown is a real state.',
      'Never check-then-insert for uniqueness; let the unique constraint decide and handle the error.',
      'Index from real queries, not from guesses; every index slows writes.',
      'Name constraints yourself so error mapping does not depend on generated names.',
    ],
    misconceptions: [
      {
        myth: 'Application validation makes database constraints redundant.',
        reality: 'Validation runs in one codebase and loses races; constraints hold for every writer even under concurrency.',
      },
      {
        myth: 'Foreign keys are indexed automatically.',
        reality: 'PostgreSQL indexes primary keys and unique constraints, not the referencing column of a foreign key.',
      },
    ],
    models: ['invariants-first', 'data-outlives-code', 'read-write-ratio'],
  },
}
