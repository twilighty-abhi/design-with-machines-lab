import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-rel-model-sql',
  moduleId: 'b3-m1-relational-model',
  title: 'The relational model and SQL',
  minutes: 30,
  objectives: [
    'Describe tables as relations: rows, columns, domains, and why row order carries no meaning',
    'Use primary, unique and foreign keys, NOT NULL and CHECK so the database enforces invariants',
    'Evaluate predicates with SQL three-valued logic and avoid the classic NULL traps (= NULL, NOT IN)',
    'Explain why SQL is declarative and what the planner is free to choose on your behalf',
    'Model constraint enforcement and three-valued logic in Go',
  ],
  skills: ['databases', 'data-structures'],
  glossary: ['sd-acid', 'sd-query-planner', 'sd-normalization', 'sd-b-tree', 'sd-sql-injection'],
  intro: md(
    "Almost every service you build stores its state in a relational database. The relational model, proposed by E. F. Codd in 1970, is the reason those databases are so durable as a design: data is stored as **relations** (tables of rows with named, typed columns), and you ask questions with a language that describes **what** you want, not **how** to fetch it.",
    "That split is powerful. You write `SELECT email FROM customers WHERE id = 42`; the database decides whether to read every row or walk an index, and it can change its mind as the data grows without you touching the query. The same model also lets the database **enforce rules** about the data: every order belongs to an existing customer, no two customers share an email, a total is never negative. Rules enforced by the database hold no matter which service, script or engineer writes the row.",
    "This lesson covers the parts of the model that bite in practice: keys and constraints, and `NULL`, which turns SQL's logic from two values into three.",
  ),
  analogy: md(
    "Think of a well-run warehouse ledger. Each page (table) has fixed columns; every line (row) has a unique stock number (primary key); a shipment line must name a stock number that exists (foreign key). The clerk refuses to write a line that breaks a rule, so the ledger is never wrong in those ways, whoever is holding the pen.",
    "You never tell the clerk which shelf to walk to first. You say \"all shipments for customer 7 last week\", and the clerk picks the fastest route: the index cards, or a walk down every aisle. That is declarative querying. And when a line says the weight is *unknown*, the clerk will not answer \"is it heavier than 10 kg?\" with yes or no; the honest answer is \"unknown\". That is `NULL`.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Run the guided steps: the same declarative `SELECT` is executed first by a sequential scan and later by an index scan, after an index exists. The query text never changes; only the plan does. The `PRIMARY KEY` on `users.id` created `users_pkey` automatically. This is a **simulation**: a small teaching SQL engine with a toy cost model, not PostgreSQL itself. It supports a subset of SQL (single-table queries, one inner join, `COUNT(*)`, `ORDER BY`, `LIMIT`); `GROUP BY`, outer joins and `CHECK`/`FOREIGN KEY` constraints are taught in text and Go in this level.",
    ),
  },
  internals: md(
    "### General theory: relations, keys, constraints",
    "- A **relation** is a set of tuples over named attributes, each attribute drawn from a **domain** (type). Consequences: rows have no inherent order (only `ORDER BY` gives one), columns are referenced by name, and a relation has no duplicate tuples. SQL relaxes the last rule: tables and query results are **bags** (multisets), which is why `DISTINCT` exists.\n- A **candidate key** is a minimal set of columns that uniquely identifies a row. One is chosen as the **primary key**; others become `UNIQUE` constraints. A **foreign key** says the values in some columns must appear as a key in another table (referential integrity).\n- **Constraints are invariants the database checks on every write**: `NOT NULL`, `UNIQUE`, `PRIMARY KEY` (= unique + not null), `FOREIGN KEY ... REFERENCES`, `CHECK (expr)`. A statement that would violate one fails and changes nothing.",
    "### Three-valued logic",
    "`NULL` means *unknown or missing*, not zero or empty. Any comparison with `NULL` (`=`, `<>`, `<`, ...) yields **UNKNOWN**, so predicates evaluate to TRUE, FALSE or UNKNOWN. `AND` is FALSE if either side is FALSE, `OR` is TRUE if either side is TRUE, and `NOT UNKNOWN` is UNKNOWN. A `WHERE` clause keeps a row only when the predicate is **TRUE**; UNKNOWN rows are dropped just like FALSE ones. A `CHECK` constraint is the opposite: it passes unless the expression is FALSE, so `CHECK (total >= 0)` accepts a NULL total.",
    "- Test for missing values with `IS NULL` / `IS NOT NULL`, which never return UNKNOWN. `IS DISTINCT FROM` is a NULL-safe `<>` (standard SQL, supported by PostgreSQL; MySQL spells the NULL-safe equality `<=>`).\n- Aggregates skip NULLs: `COUNT(col)` counts non-NULL values, `COUNT(*)` counts rows, and `SUM`/`AVG` over no non-NULL values return NULL.\n- `x NOT IN (subquery)` can never be TRUE once the subquery returns a single NULL: it is FALSE for values in the list and UNKNOWN for all others, so the query silently returns nothing. Prefer `NOT EXISTS`.",
    "### PostgreSQL (documented behavior)",
    "- `PRIMARY KEY` and `UNIQUE` are enforced by an automatically created unique **B-tree index**. A foreign key is checked against the referenced table's unique index, but the **referencing column is not indexed automatically**; the docs recommend indexing it, because deleting or updating a referenced row must find referencing rows.\n- By default a `UNIQUE` constraint treats NULLs as distinct, so many rows may have NULL in a unique column. Since PostgreSQL 15, `UNIQUE NULLS NOT DISTINCT` changes that.\n- Foreign keys can be `DEFERRABLE INITIALLY DEFERRED`, checked at commit instead of per statement. Referential actions (`ON DELETE CASCADE | RESTRICT | SET NULL | NO ACTION`) choose what happens to referencing rows. A NULL in a foreign-key column satisfies the constraint (with the default `MATCH SIMPLE`).\n- Violations raise errors with stable SQLSTATE codes: `23505` unique_violation, `23503` foreign_key_violation, `23514` check_violation, `23502` not_null_violation. Your Go code can map them to domain errors.",
    "### MySQL / InnoDB differences worth knowing",
    "- InnoDB **requires** an index whose leading columns are the foreign-key columns and **creates one automatically** if none exists.\n- Before MySQL 8.0.16, `CHECK` constraints were parsed and **ignored**; from 8.0.16 they are enforced. Schemas ported from old MySQL may have checks that never ran.\n- InnoDB stores each table clustered on its primary key (the rows live in the primary key's B-tree), so the choice of primary key also decides physical row order. PostgreSQL tables are unordered heaps (see the storage lesson).",
    "### Declarative means the planner chooses",
    "SQL fixes the *result*, not the *algorithm*. Without `ORDER BY`, row order is whatever the chosen plan produces and can change between runs, versions or data sizes. The planner may reorder joins, push filters down, or use any index that returns the same answer. The next module opens up how it chooses.",
  ),
  deepDive: md(
    "### Constraints from Go: let the database decide",
    "A common bug is \"check, then insert\": `SELECT` to see if an email exists, then `INSERT`. Two concurrent requests both see no row and both insert; without a `UNIQUE` constraint you get a duplicate, with one the second insert fails anyway. So make the constraint the single source of truth and translate its error:",
    fence(`// Not runnable here: needs a PostgreSQL server and the pgx driver.
package store

import (
	"context"
	"database/sql"
	"errors"

	"github.com/jackc/pgx/v5/pgconn"
)

var (
	ErrEmailTaken      = errors.New("email already registered")
	ErrUnknownCustomer = errors.New("customer does not exist")
)

// Schema (in a migration):
//
//	CREATE TABLE customers (
//	  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
//	  email text NOT NULL UNIQUE
//	);
//	CREATE TABLE orders (
//	  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
//	  customer_id bigint NOT NULL REFERENCES customers (id),
//	  total_cents bigint NOT NULL CHECK (total_cents >= 0)
//	);
//	CREATE INDEX ON orders (customer_id); -- PostgreSQL does not create this for you

type Store struct{ db *sql.DB }

// CreateCustomer lets the UNIQUE constraint decide, instead of a racy "SELECT then INSERT".
func (s *Store) CreateCustomer(ctx context.Context, email string) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx,
		\`INSERT INTO customers (email) VALUES ($1) RETURNING id\`, email).Scan(&id)
	return id, mapConstraint(err)
}

// CreateOrder relies on the foreign key and CHECK constraints.
func (s *Store) CreateOrder(ctx context.Context, customerID, totalCents int64) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx,
		\`INSERT INTO orders (customer_id, total_cents) VALUES ($1, $2) RETURNING id\`,
		customerID, totalCents).Scan(&id)
	return id, mapConstraint(err)
}

// mapConstraint turns PostgreSQL SQLSTATE codes into domain errors.
func mapConstraint(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return err
	}
	switch pgErr.Code {
	case "23505": // unique_violation
		return ErrEmailTaken
	case "23503": // foreign_key_violation
		return ErrUnknownCustomer
	}
	return err
}`),
    "The pattern generalizes: `INSERT ... ON CONFLICT (email) DO NOTHING` (PostgreSQL) or `INSERT ... ON DUPLICATE KEY UPDATE` (MySQL) when a duplicate is an expected outcome rather than an error.",
    "### The relational algebra underneath",
    "Every SQL query maps to a few operators over relations: **selection** (σ, `WHERE`), **projection** (π, the `SELECT` list), **join** (⋈), **union/difference**, plus grouping and aggregation. The planner rewrites trees of these operators into equivalent, cheaper trees (for example, applying a selection before a join). That is only possible because the language says what, not how.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Constraints as the last line of defence',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Accounts API (Go)', x: 470, y: 220, replicas: 3 },
            { id: 'job', kind: 'worker', label: 'Import job', x: 470, y: 440 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 760, y: 300, replicas: 2, config: { constraints: 'PK, UNIQUE(email), FK orders.customer_id, CHECK total >= 0' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'INSERT / SELECT' },
            { id: 'e4', from: 'job', to: 'db', protocol: 'sql', label: 'bulk INSERT' },
          ],
          flows: [
            {
              id: 'f1', name: 'Two concurrent sign-ups with the same email',
              steps: [
                { edge: 'e1', note: 'Two requests for ann@example.com arrive at the same moment.' },
                { edge: 'e2', note: 'They land on different API replicas, so no in-process lock can serialize them.' },
                { edge: 'e3', note: 'Both run INSERT. The unique index admits the first; the second fails with SQLSTATE 23505.' },
                { edge: 'e3', reverse: true, note: 'The Go code maps 23505 to ErrEmailTaken and the handler returns 409 Conflict.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'A buggy import job',
              steps: [
                { edge: 'e4', note: 'A one-off script inserts orders for customer ids that do not exist. It never went through the API\'s validation.' },
                { edge: 'e4', reverse: true, note: 'The foreign key rejects the batch (23503). Validation in one service protects one path; a constraint protects every path.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Application validation gives good error messages; database constraints give guarantees. Several API replicas, background jobs and ad-hoc scripts all write to the same tables, and only the database sees every write. Keep both: validate early for UX, constrain in the schema for correctness.",
    ),
  },
  tradeoffs: md(
    "Constraints are cheap insurance, but not free and not universal.",
    "- **Enforce in the database vs in the application.** Database constraints hold for every writer and close race conditions (unique checks are atomic with the insert). Application checks can express rules that span services or need external data, and give friendlier errors. Most systems need both.\n- **Foreign keys vs write cost and coupling.** Each foreign key adds a lookup on insert/update of the child and a search of the child table when the parent is deleted or its key updated (slow without an index on the referencing column). Very high-ingest tables and sharded databases (where parent and child may live on different shards) sometimes drop foreign keys and verify integrity asynchronously; that is a deliberate trade, not a default.\n- **NULL vs a sentinel value.** NULL honestly models \"unknown\" and works with `UNIQUE` and foreign keys, but drags three-valued logic into every query. A `NOT NULL` column with a meaningful default (`0`, `''`, `'unknown'`) is simpler to query, but only when the sentinel cannot be confused with real data.\n- **Natural vs surrogate primary keys.** An email as primary key is meaningful but changes; a generated `bigint` identity is stable and compact. The schema-modeling lesson covers this in depth.\n- **CHECK constraints vs flexibility.** A CHECK makes bad data impossible, and changing it later needs a migration that validates existing rows. That cost is usually worth it for invariants (non-negative money), not for business rules that change monthly.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// Tri is SQL's three-valued logic: a predicate is TRUE, FALSE or UNKNOWN.
type Tri int

const (
	False Tri = iota
	Unknown
	True
)

func (t Tri) String() string { return [...]string{"FALSE", "UNKNOWN", "TRUE"}[t] }

func and(a, b Tri) Tri { return min(a, b) } // FALSE < UNKNOWN < TRUE
func or(a, b Tri) Tri  { return max(a, b) }
func not(a Tri) Tri    { return True - a }

// User is one row. Age is nullable: nil means NULL (unknown), not zero.
type User struct {
	ID   int
	Name string
	Age  *int
}

// gt implements "age > n": any comparison with NULL is UNKNOWN.
func gt(age *int, n int) Tri {
	if age == nil {
		return Unknown
	}
	if *age > n {
		return True
	}
	return False
}

// eqNull implements "age = NULL", which is always UNKNOWN.
func eqNull(age *int) Tri { return Unknown }

// isNull implements "age IS NULL", which is never UNKNOWN.
func isNull(age *int) Tri {
	if age == nil {
		return True
	}
	return False
}

// where keeps a row only when the predicate is TRUE, like SQL's WHERE.
func where(rows []User, pred func(User) Tri) []string {
	var names []string
	for _, r := range rows {
		if pred(r) == True {
			names = append(names, r.Name)
		}
	}
	return names
}

func main() {
	age := func(n int) *int { return &n }
	users := []User{
		{1, "ann", age(34)},
		{2, "bob", age(25)},
		{3, "cy", nil}, // age unknown
	}

	fmt.Println("age > 30:        ", where(users, func(u User) Tri { return gt(u.Age, 30) }))
	fmt.Println("NOT (age > 30):  ", where(users, func(u User) Tri { return not(gt(u.Age, 30)) }))
	fmt.Println("age = NULL:      ", where(users, func(u User) Tri { return eqNull(u.Age) }))
	fmt.Println("age IS NULL:     ", where(users, func(u User) Tri { return isNull(u.Age) }))
	fmt.Println("age > 30 OR TRUE:", where(users, func(u User) Tri { return or(gt(u.Age, 30), True) }))

	fmt.Println()
	for _, a := range []Tri{True, Unknown, False} {
		for _, b := range []Tri{True, Unknown, False} {
			fmt.Printf("%-7v AND %-7v = %-7v | OR = %v\\n", a, b, and(a, b), or(a, b))
		}
	}
}`,
    expectedOutput: `age > 30:         [ann]
NOT (age > 30):   [bob]
age = NULL:       []
age IS NULL:      [cy]
age > 30 OR TRUE: [ann bob cy]

TRUE    AND TRUE    = TRUE    | OR = TRUE
TRUE    AND UNKNOWN = UNKNOWN | OR = TRUE
TRUE    AND FALSE   = FALSE   | OR = TRUE
UNKNOWN AND TRUE    = UNKNOWN | OR = TRUE
UNKNOWN AND UNKNOWN = UNKNOWN | OR = UNKNOWN
UNKNOWN AND FALSE   = FALSE   | OR = UNKNOWN
FALSE   AND TRUE    = FALSE   | OR = TRUE
FALSE   AND UNKNOWN = FALSE   | OR = UNKNOWN
FALSE   AND FALSE   = FALSE   | OR = FALSE`,
  },
  walkthrough: [
    { lines: [5, 18], text: "`Tri` models SQL's three truth values, ordered FALSE < UNKNOWN < TRUE. With that order, `AND` is simply the minimum and `OR` the maximum, and `NOT` mirrors the value around UNKNOWN. Check the truth table printed at the end against the rules in the lesson." },
    { lines: [20, 25], text: "A row whose `Age` is a pointer: `nil` is SQL NULL. Using `0` would be wrong: an unknown age is not age zero. In Go with `database/sql` you would scan such a column into `sql.Null[int]` or `*int`." },
    { lines: [27, 47], text: "Comparisons: `gt` returns UNKNOWN when the value is NULL. `eqNull` shows that `age = NULL` is UNKNOWN for **every** row, even rows whose age is NULL. `isNull` is the operator that actually tests for NULL and never returns UNKNOWN." },
    { lines: [49, 58], text: "`where` mirrors SQL's `WHERE`: keep the row only if the predicate is TRUE. UNKNOWN is dropped exactly like FALSE." },
    { lines: [60, 72], text: "Three users, one with unknown age. `age > 30` keeps ann; `NOT (age > 30)` keeps only bob. cy appears in **neither** result, so the two queries do not add up to the whole table. `age = NULL` returns nothing; `age IS NULL` finds cy. `OR TRUE` makes the predicate TRUE even for cy." },
    { lines: [74, 80], text: "The full AND/OR truth table. Note `UNKNOWN AND FALSE = FALSE` and `UNKNOWN OR TRUE = TRUE`: the unknown value cannot change those outcomes, so SQL does not propagate UNKNOWN there." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Break the assumption that a key is unique, and see who stops you. The lab supports `PRIMARY KEY` and `CREATE UNIQUE INDEX`.",
      "1. Run `CREATE TABLE accounts (id int PRIMARY KEY, email text)` and `INSERT INTO accounts VALUES (1, 'ann@example.com')`.\n2. Run `INSERT INTO accounts VALUES (1, 'other@example.com')`. **Expect:** `duplicate key value violates unique constraint`, with the duplicated key in the detail: the primary key's unique index rejected it.\n3. Insert `(2, 'ann@example.com')`. **Expect:** it succeeds; nothing says emails are unique yet.\n4. Run `CREATE UNIQUE INDEX accounts_email ON accounts (email)`. **Expect:** it fails, because the existing data already violates the rule. A constraint added late must first clean up the data it should have prevented.\n5. `DELETE FROM accounts WHERE id = 2`, create the unique index again, and repeat step 3. **Expect:** now the duplicate is rejected.\n6. Insert ids 5, 3 and 4 (with distinct emails) and run `SELECT * FROM accounts` without `ORDER BY`. **Expect:** rows in heap (insertion) order 1, 5, 3, 4, because that is what a sequential scan produces. Add `ORDER BY id` to get a defined order; without it, the order is whatever the plan produces and can change.",
      "In PostgreSQL, also try `CREATE TABLE t (x int UNIQUE)` and insert `NULL` twice (allowed: NULLs are distinct by default) and then `SELECT 1 WHERE 3 NOT IN (1, NULL)` (returns no row).",
    ),
  },
  production: md(
    "- **Name your constraints** (`CONSTRAINT orders_customer_fk FOREIGN KEY ...`). Error messages and SQLSTATE-to-domain-error mapping can then switch on `pgErr.ConstraintName` when one table has several unique constraints.\n- **Index foreign-key columns** in PostgreSQL unless the parent is never deleted or updated. An unindexed FK turns `DELETE FROM customers WHERE id = $1` into a sequential scan of `orders` while holding locks.\n- **Adding constraints to big live tables**: `ALTER TABLE ... ADD CONSTRAINT ... NOT VALID` then `VALIDATE CONSTRAINT` (PostgreSQL) avoids a long blocking validation; build unique indexes with `CREATE UNIQUE INDEX CONCURRENTLY` first. The zero-downtime migrations lesson covers this.\n- **Watch for NULL in analytics**: averages and counts silently skip NULLs. Decide per column whether NULL means \"unknown\", \"not applicable\" or a bug, and document it.\n- **Never build SQL by string concatenation.** Use placeholders (`$1` in PostgreSQL drivers, `?` in MySQL drivers) so values are sent separately from the query text, which prevents SQL injection and lets the server reuse plans.",
  ),
  mistakes: [
    {
      title: 'Comparing with NULL using =',
      wrong: `SELECT * FROM users WHERE deleted_at = NULL;   -- always empty
SELECT * FROM users WHERE deleted_at <> NULL;  -- also always empty`,
      right: `SELECT * FROM users WHERE deleted_at IS NULL;
SELECT * FROM users WHERE deleted_at IS NOT NULL;`,
      explanation: "`deleted_at = NULL` is UNKNOWN for every row (including rows where `deleted_at` is NULL), and `WHERE` keeps only TRUE rows. The query is valid SQL, so nothing warns you; it just returns nothing.",
    },
    {
      title: 'NOT IN with a nullable subquery',
      wrong: `SELECT * FROM customers
WHERE id NOT IN (SELECT referred_by FROM customers);  -- referred_by is nullable`,
      right: `SELECT * FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM customers r WHERE r.referred_by = c.id);`,
      explanation: "`x NOT IN (a, b, NULL)` means `x <> a AND x <> b AND x <> NULL`; the last term is UNKNOWN, so the whole predicate can never be TRUE. One NULL in the subquery empties the result. `NOT EXISTS` has no such trap.",
    },
    {
      title: 'Check-then-insert instead of a unique constraint',
      wrong: `var n int
db.QueryRowContext(ctx, "SELECT count(*) FROM customers WHERE email = $1", email).Scan(&n)
if n == 0 {
	db.ExecContext(ctx, "INSERT INTO customers (email) VALUES ($1)", email)
}`,
      right: `// schema: email text NOT NULL UNIQUE
_, err := db.ExecContext(ctx, "INSERT INTO customers (email) VALUES ($1)", email)
// map SQLSTATE 23505 to ErrEmailTaken`,
      explanation: "Two requests can both see `n == 0` and both insert. Without a constraint you now have duplicates; the read did not lock anything, and no isolation level lets it see the other transaction's uncommitted insert. Let the unique index arbitrate and handle its error. The wrong version also ignores both errors.",
    },
    {
      title: 'Relying on row order without ORDER BY',
      explanation: "`SELECT * FROM events LIMIT 10` returns *some* 10 rows. On a fresh table it often looks like insertion order, which is why tests pass; after updates, VACUUM, a new index or a parallel plan, the order changes. Pagination without a deterministic `ORDER BY` (ending in a unique column) skips and duplicates rows.",
    },
  ],
  bestPractices: [
    "Give every table a primary key, and declare `NOT NULL` on every column that should never be missing; nullable should be a decision, not a default.",
    "Encode invariants as constraints (`UNIQUE`, `FOREIGN KEY`, `CHECK`) and map their SQLSTATE codes to domain errors in Go.",
    "In PostgreSQL, index foreign-key columns that are used for joins or whose parents get deleted.",
    "Test for missing values with `IS NULL`, compare nullable columns with `IS DISTINCT FROM`, and use `NOT EXISTS` instead of `NOT IN` over nullable subqueries.",
    "Always use `ORDER BY` when order matters, and placeholders for every value.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "`orders.discount` is nullable. Which predicate returns orders that have **no** discount, including those where discount is NULL?",
      options: [
        "`WHERE discount = 0 OR discount = NULL`",
        "`WHERE NOT (discount > 0)`",
        "`WHERE discount IS NULL OR discount = 0`",
        "`WHERE discount <> 1`",
      ],
      answer: 2,
      explanation: "Only `IS NULL` matches NULLs. `discount = NULL` is always UNKNOWN; `NOT (discount > 0)` is UNKNOWN when discount is NULL, so those rows are dropped; `<> 1` is wrong for other values and also drops NULLs.",
    },
    {
      kind: 'predict',
      prompt: "This Go program mimics `SELECT COUNT(*), COUNT(age), AVG(age)` over four users, two with unknown age. What does it print?",
      code: `package main

import "fmt"

func main() {
	// ages of four users; nil is NULL
	a, b := 30, 50
	ages := []*int{&a, nil, &b, nil}

	countStar, countAge, sum := 0, 0, 0
	for _, x := range ages {
		countStar++ // COUNT(*) counts rows
		if x != nil {
			countAge++ // COUNT(age) and SUM(age) skip NULLs
			sum += *x
		}
	}
	fmt.Println(countStar, countAge, sum/countAge)
}`,
      answer: `4 2 40`,
      explanation: "`COUNT(*)` counts rows (4). `COUNT(age)` and `SUM(age)` skip NULLs, so the average is (30 + 50) / 2 = 40, not 80 / 4 = 20. SQL's `AVG` behaves the same way: NULLs are not zeros.",
    },
    {
      kind: 'mcq',
      prompt: "In PostgreSQL you declare `orders.customer_id bigint REFERENCES customers (id)`. What does PostgreSQL create automatically?",
      options: [
        "An index on `orders.customer_id` and one on `customers.id`",
        "Nothing extra: `customers.id` must already have a unique index (its primary key); `orders.customer_id` is not indexed unless you create one",
        "An index on `orders.customer_id` only",
        "A trigger that deletes orders when a customer is deleted",
      ],
      answer: 1,
      explanation: "The referenced columns must be a primary key or unique constraint (which already has an index). PostgreSQL does not index the referencing column; MySQL/InnoDB does create one automatically. Without it, deleting a customer scans `orders`. Cascading deletes only happen with `ON DELETE CASCADE`.",
    },
    {
      kind: 'findbug',
      prompt: "This query is meant to list soft-deleted users, but it always returns zero rows. Click the buggy line.",
      code: `func deletedUsers(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, \`
		SELECT id, email
		FROM users
		WHERE deleted_at = NULL
		ORDER BY id\`)
}`,
      bugLines: [5],
      explanation: "`deleted_at = NULL` is UNKNOWN for every row, so `WHERE` filters out everything. It must be `deleted_at IS NOT NULL` (deleted users) or `IS NULL` (live ones).",
    },
  ],
  exercises: [
    {
      id: 'b3-rel-three-valued-logic',
      title: 'Three-valued logic and the NOT IN trap',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement SQL's `AND`, `OR` and `NOT` over the `Tri` type (FALSE, UNKNOWN, TRUE), then `In(x, list)`, which evaluates `x IN (list...)` where any value may be NULL (`nil`).",
        "`x IN (a, b)` is defined as `x = a OR x = b`; `Eq` is already written and returns UNKNOWN when either side is NULL. The tests check the full truth tables and the famous trap: `3 NOT IN (1, NULL)` is UNKNOWN, not TRUE.",
      ),
      starter: `package main

import "fmt"

// Tri is SQL's three-valued logic.
type Tri int

const (
	False Tri = iota
	Unknown
	True
)

func (t Tri) String() string { return [...]string{"FALSE", "UNKNOWN", "TRUE"}[t] }

// And, Or and Not must follow SQL's truth tables.
func And(a, b Tri) Tri {
	// TODO: FALSE wins; otherwise UNKNOWN wins; TRUE only if both are TRUE
	return False
}

func Or(a, b Tri) Tri {
	// TODO: TRUE wins; otherwise UNKNOWN wins; FALSE only if both are FALSE
	return False
}

func Not(a Tri) Tri {
	// TODO: NOT UNKNOWN is UNKNOWN
	return False
}

// Eq compares two nullable ints: NULL = anything is UNKNOWN.
func Eq(a, b *int) Tri {
	if a == nil || b == nil {
		return Unknown
	}
	if *a == *b {
		return True
	}
	return False
}

// In implements "x IN (list...)": it is x = l1 OR x = l2 OR ...
func In(x *int, list []*int) Tri {
	// TODO: combine Eq(x, v) for every v with Or, starting from FALSE
	return False
}

func main() {
	p := func(n int) *int { return &n }
	fmt.Println(And(True, Unknown), Or(False, Unknown), Not(Unknown))
	fmt.Println(In(p(1), []*int{p(1), nil}), In(p(3), []*int{p(1), nil}), Not(In(p(3), []*int{p(1), nil})))
}`,
      solution: `package main

import "fmt"

// Tri is SQL's three-valued logic.
type Tri int

const (
	False Tri = iota
	Unknown
	True
)

func (t Tri) String() string { return [...]string{"FALSE", "UNKNOWN", "TRUE"}[t] }

// And, Or and Not follow SQL's truth tables.
func And(a, b Tri) Tri { return min(a, b) }
func Or(a, b Tri) Tri  { return max(a, b) }
func Not(a Tri) Tri    { return True - a }

// Eq compares two nullable ints: NULL = anything is UNKNOWN.
func Eq(a, b *int) Tri {
	if a == nil || b == nil {
		return Unknown
	}
	if *a == *b {
		return True
	}
	return False
}

// In implements "x IN (list...)": it is x = l1 OR x = l2 OR ...
func In(x *int, list []*int) Tri {
	res := False
	for _, v := range list {
		res = Or(res, Eq(x, v))
	}
	return res
}

func main() {
	p := func(n int) *int { return &n }
	fmt.Println(And(True, Unknown), Or(False, Unknown), Not(Unknown))
	fmt.Println(In(p(1), []*int{p(1), nil}), In(p(3), []*int{p(1), nil}), Not(In(p(3), []*int{p(1), nil})))
}`,
      hints: [
        "Order the constants FALSE < UNKNOWN < TRUE (they already are). Then AND is the smaller of the two values and OR the larger.",
        "NOT swaps TRUE and FALSE and leaves UNKNOWN alone: `True - a` does exactly that with values 0, 1, 2.",
        "For In, start with `res := False` and do `res = Or(res, Eq(x, v))` for each element.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestTruthTables(t *testing.T) {
	all := []Tri{False, Unknown, True}
	wantAnd := [3][3]Tri{{False, False, False}, {False, Unknown, Unknown}, {False, Unknown, True}}
	wantOr := [3][3]Tri{{False, Unknown, True}, {Unknown, Unknown, True}, {True, True, True}}
	for i, a := range all {
		for j, b := range all {
			if got := And(a, b); got != wantAnd[i][j] {
				t.Errorf("And(%v, %v) = %v, want %v", a, b, got, wantAnd[i][j])
			}
			if got := Or(a, b); got != wantOr[i][j] {
				t.Errorf("Or(%v, %v) = %v, want %v", a, b, got, wantOr[i][j])
			}
		}
	}
	for _, c := range []struct{ in, want Tri }{{True, False}, {False, True}, {Unknown, Unknown}} {
		if got := Not(c.in); got != c.want {
			t.Errorf("Not(%v) = %v, want %v", c.in, got, c.want)
		}
	}
}

func TestIn(t *testing.T) {
	p := func(n int) *int { return &n }
	cases := []struct {
		name string
		x    *int
		list []*int
		want Tri
	}{
		{"match", p(2), []*int{p(1), p(2)}, True},
		{"no match", p(3), []*int{p(1), p(2)}, False},
		{"match despite NULL in list", p(1), []*int{p(1), nil}, True},
		{"no match with NULL in list", p(3), []*int{p(1), nil}, Unknown},
		{"NULL x", nil, []*int{p(1), p(2)}, Unknown},
		{"empty list", p(1), nil, False},
	}
	for _, c := range cases {
		if got := In(c.x, c.list); got != c.want {
			t.Errorf("%s: In = %v, want %v", c.name, got, c.want)
		}
	}
	// The NOT IN trap: with a NULL in the list, NOT IN is never TRUE.
	if got := Not(In(p(3), []*int{p(1), nil})); got == True {
		t.Errorf("3 NOT IN (1, NULL) = TRUE; SQL says UNKNOWN, so WHERE drops the row")
	}
}` },
      expectedOutputDescription: "`TestTruthTables` and `TestIn` pass.",
    },
    {
      id: 'b3-rel-constraints',
      title: 'Enforce keys, foreign keys and CHECK',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The starter is an in-memory model of two tables:",
        fence(`customers(id PRIMARY KEY, email text NOT NULL UNIQUE)
orders(id PRIMARY KEY, customer_id int NULL REFERENCES customers(id) ON DELETE RESTRICT,
       total int CHECK (total >= 0))`, 'sql'),
        "Make `InsertCustomer`, `InsertOrder` and `DeleteCustomer` enforce these constraints the way a database does: return `ErrNotNull`, `ErrUnique`, `ErrForeignKey` or `ErrCheck`, and **store nothing** when a write is rejected. As in SQL, a NULL `customer_id` (`nil`) satisfies the foreign key. Deleting a customer frees its email for reuse.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// The errors a real database returns for constraint violations
// (PostgreSQL SQLSTATE 23505, 23503, 23514, 23502).
var (
	ErrUnique     = errors.New("unique violation")
	ErrForeignKey = errors.New("foreign key violation")
	ErrCheck      = errors.New("check violation")
	ErrNotNull    = errors.New("not-null violation")
)

// customers(id PRIMARY KEY, email text NOT NULL UNIQUE)
type Customer struct {
	ID    int
	Email string // "" stands for NULL
}

// orders(id PRIMARY KEY, customer_id int NULL REFERENCES customers(id), total int CHECK (total >= 0))
type Order struct {
	ID         int
	CustomerID *int // nil = NULL: an order not (yet) assigned to a customer
	Total      int
}

type DB struct {
	customers map[int]Customer
	emails    map[string]bool
	orders    map[int]Order
}

func NewDB() *DB {
	return &DB{customers: map[int]Customer{}, emails: map[string]bool{}, orders: map[int]Order{}}
}

// InsertCustomer enforces NOT NULL email, PRIMARY KEY id and UNIQUE email.
func (db *DB) InsertCustomer(c Customer) error {
	// TODO: NOT NULL email, unique id, unique email
	db.customers[c.ID] = c
	db.emails[c.Email] = true
	return nil
}

// InsertOrder enforces PRIMARY KEY id, CHECK (total >= 0) and the foreign key.
// A NULL customer_id satisfies the foreign key, exactly as in SQL.
func (db *DB) InsertOrder(o Order) error {
	// TODO: unique id, CHECK total >= 0, foreign key (NULL is allowed)
	db.orders[o.ID] = o
	return nil
}

// DeleteCustomer behaves like ON DELETE RESTRICT: it refuses while orders reference the row.
func (db *DB) DeleteCustomer(id int) error {
	// TODO: refuse while any order references id (ON DELETE RESTRICT)
	if c, ok := db.customers[id]; ok {
		delete(db.emails, c.Email)
		delete(db.customers, id)
	}
	return nil
}

func main() {
	db := NewDB()
	one := 1
	fmt.Println(db.InsertCustomer(Customer{1, "ann@example.com"}))
	fmt.Println(db.InsertCustomer(Customer{2, "ann@example.com"}))
	fmt.Println(db.InsertOrder(Order{10, &one, 50}))
	fmt.Println(db.DeleteCustomer(1))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// The errors a real database returns for constraint violations
// (PostgreSQL SQLSTATE 23505, 23503, 23514, 23502).
var (
	ErrUnique     = errors.New("unique violation")
	ErrForeignKey = errors.New("foreign key violation")
	ErrCheck      = errors.New("check violation")
	ErrNotNull    = errors.New("not-null violation")
)

// customers(id PRIMARY KEY, email text NOT NULL UNIQUE)
type Customer struct {
	ID    int
	Email string // "" stands for NULL
}

// orders(id PRIMARY KEY, customer_id int NULL REFERENCES customers(id), total int CHECK (total >= 0))
type Order struct {
	ID         int
	CustomerID *int // nil = NULL: an order not (yet) assigned to a customer
	Total      int
}

type DB struct {
	customers map[int]Customer
	emails    map[string]bool
	orders    map[int]Order
}

func NewDB() *DB {
	return &DB{customers: map[int]Customer{}, emails: map[string]bool{}, orders: map[int]Order{}}
}

// InsertCustomer enforces NOT NULL email, PRIMARY KEY id and UNIQUE email.
func (db *DB) InsertCustomer(c Customer) error {
	if c.Email == "" {
		return ErrNotNull
	}
	if _, ok := db.customers[c.ID]; ok {
		return ErrUnique
	}
	if db.emails[c.Email] {
		return ErrUnique
	}
	db.customers[c.ID] = c
	db.emails[c.Email] = true
	return nil
}

// InsertOrder enforces PRIMARY KEY id, CHECK (total >= 0) and the foreign key.
// A NULL customer_id satisfies the foreign key, exactly as in SQL.
func (db *DB) InsertOrder(o Order) error {
	if _, ok := db.orders[o.ID]; ok {
		return ErrUnique
	}
	if o.Total < 0 {
		return ErrCheck
	}
	if o.CustomerID != nil {
		if _, ok := db.customers[*o.CustomerID]; !ok {
			return ErrForeignKey
		}
	}
	db.orders[o.ID] = o
	return nil
}

// DeleteCustomer behaves like ON DELETE RESTRICT: it refuses while orders reference the row.
func (db *DB) DeleteCustomer(id int) error {
	for _, o := range db.orders {
		if o.CustomerID != nil && *o.CustomerID == id {
			return ErrForeignKey
		}
	}
	if c, ok := db.customers[id]; ok {
		delete(db.emails, c.Email)
		delete(db.customers, id)
	}
	return nil
}

func main() {
	db := NewDB()
	one := 1
	fmt.Println(db.InsertCustomer(Customer{1, "ann@example.com"}))
	fmt.Println(db.InsertCustomer(Customer{2, "ann@example.com"}))
	fmt.Println(db.InsertOrder(Order{10, &one, 50}))
	fmt.Println(db.DeleteCustomer(1))
}`,
      hints: [
        "Check every constraint before mutating any map, and return on the first violation.",
        "Unique email needs its own lookup structure: the `emails` set. Remember to remove the email when the customer is deleted.",
        "For the foreign key, only check when `o.CustomerID != nil`. For RESTRICT, scan `db.orders` for any order whose CustomerID points at the id.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestConstraints(t *testing.T) {
	p := func(n int) *int { return &n }
	db := NewDB()
	steps := []struct {
		name string
		do   func() error
		want error
	}{
		{"insert ann", func() error { return db.InsertCustomer(Customer{1, "ann@example.com"}) }, nil},
		{"duplicate id", func() error { return db.InsertCustomer(Customer{1, "other@example.com"}) }, ErrUnique},
		{"duplicate email", func() error { return db.InsertCustomer(Customer{2, "ann@example.com"}) }, ErrUnique},
		{"NULL email", func() error { return db.InsertCustomer(Customer{3, ""}) }, ErrNotNull},
		{"insert bob", func() error { return db.InsertCustomer(Customer{2, "bob@example.com"}) }, nil},
		{"order for ann", func() error { return db.InsertOrder(Order{10, p(1), 50}) }, nil},
		{"order for missing customer", func() error { return db.InsertOrder(Order{11, p(99), 5}) }, ErrForeignKey},
		{"negative total", func() error { return db.InsertOrder(Order{12, p(2), -1}) }, ErrCheck},
		{"duplicate order id", func() error { return db.InsertOrder(Order{10, p(2), 5}) }, ErrUnique},
		{"NULL customer_id passes the FK", func() error { return db.InsertOrder(Order{13, nil, 0}) }, nil},
		{"delete referenced ann", func() error { return db.DeleteCustomer(1) }, ErrForeignKey},
		{"delete unreferenced bob", func() error { return db.DeleteCustomer(2) }, nil},
		{"bob's email is free again", func() error { return db.InsertCustomer(Customer{4, "bob@example.com"}) }, nil},
		{"order for deleted bob", func() error { return db.InsertOrder(Order{14, p(2), 5}) }, ErrForeignKey},
	}
	for _, s := range steps {
		if got := s.do(); !errors.Is(got, s.want) {
			t.Errorf("%s: got %v, want %v", s.name, got, s.want)
		}
	}
	if len(db.orders) != 2 {
		t.Errorf("orders table has %d rows, want 2: rejected inserts must not store anything", len(db.orders))
	}
}` },
      expectedOutputDescription: "`TestConstraints` passes: every violation returns the right error and rejected writes leave no rows behind.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents NOT NULL, CHECK, UNIQUE (with `NULLS NOT DISTINCT` since 15), PRIMARY KEY, FOREIGN KEY and EXCLUDE constraints in [Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html), including the advice to index referencing columns.\n- **MySQL** documents that InnoDB [creates an index for foreign keys automatically](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html), and that [CHECK constraints](https://dev.mysql.com/doc/refman/8.0/en/create-table-check-constraints.html) were parsed and ignored before 8.0.16. Schemas that moved between engines can carry assumptions that no longer hold.\n- **The general pattern**: teams that let the database enforce uniqueness and referential integrity, and map constraint errors to API errors (409 Conflict for duplicates, 422 for invalid references), avoid an entire class of race-condition bugs that application-only checks cannot prevent under concurrency.",
  ),
  goConnection: {
    lessons: ['l5-sql-schema', 'l5-sql-queries', 'l5-database-sql-basics', 'l2-pointers', 'l2-errors-is-as'],
    note: md(
      "Nullable columns map to Go as pointers (`*int`) or `sql.Null[T]` (generic since Go 1.22): the zero value is not NULL, so scanning a NULL into a plain `int` fails with an error. The exercise uses `*int` for exactly that reason.",
      "Constraint violations reach Go as driver errors. Unwrap them with `errors.As` into the driver's error type (`*pgconn.PgError` for pgx) and switch on the SQLSTATE `Code`, then return sentinel domain errors that callers check with `errors.Is` (`l2-errors-is-as`). Schema and query basics are in `l5-sql-schema` and `l5-sql-queries`.",
    ),
  },
  summary: [
    "A relation is an unordered set of typed rows; SQL tables are bags, and only ORDER BY defines order.",
    "Keys and constraints (PRIMARY KEY, UNIQUE, FOREIGN KEY, NOT NULL, CHECK) are invariants the database enforces for every writer, atomically.",
    "NULL means unknown: comparisons with NULL are UNKNOWN, WHERE keeps only TRUE, CHECK rejects only FALSE; use IS NULL, IS DISTINCT FROM and NOT EXISTS.",
    "PostgreSQL indexes primary keys and unique constraints automatically but not foreign-key columns; InnoDB indexes FK columns automatically.",
    "SQL is declarative: you specify the result, the planner picks the algorithm, and it may pick differently as data changes.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Constraints', url: 'https://www.postgresql.org/docs/current/ddl-constraints.html', kind: 'official' },
    { title: 'PostgreSQL: Comparison functions and operators (IS NULL, IS DISTINCT FROM)', url: 'https://www.postgresql.org/docs/current/functions-comparison.html', kind: 'official' },
    { title: 'PostgreSQL: Subquery expressions (EXISTS, IN, NOT IN)', url: 'https://www.postgresql.org/docs/current/functions-subquery.html', kind: 'official' },
    { title: 'MySQL: FOREIGN KEY constraints', url: 'https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html', kind: 'official' },
    { title: 'MySQL: Working with NULL values', url: 'https://dev.mysql.com/doc/refman/8.4/en/working-with-null.html', kind: 'official' },
  ],
  thinking: {
    model: 'A table is a set of facts the database promises are true, and constraints are the rules it checks for every writer, on every commit. SQL lets you say which facts you want, not how to fetch them, and every NULL is an "I don\'t know" that makes any comparison it touches unknown too.',
    questions: [
      'What must always be true about this data, and is the database enforcing it or only my code?',
      'Which columns can be NULL, and what does each predicate do when one of them is?',
      'Could two concurrent writers both pass my application check?',
      'Am I depending on an order, a plan or a behaviour the SQL never asked for?',
      'Does this rule hold the same way in PostgreSQL and MySQL, or am I relying on one engine?',
    ],
    approach: [
      'Write the invariants in plain words ("one account per email", "quantity is positive") and turn each into a key or constraint.',
      'For every WHERE and JOIN predicate, ask what happens with NULL on either side, and switch to `IS NULL`, `IS DISTINCT FROM` or `NOT EXISTS` where needed.',
      'Replace check-then-insert code with an insert that relies on the constraint and handle the violation error.',
      'Add `ORDER BY` wherever order matters, including before `LIMIT`.',
    ],
    rulesOfThumb: [
      'If a rule matters, put it in the schema; application checks are a friendly error message, not a guarantee.',
      'Make columns `NOT NULL` by default and allow NULL only when "unknown" is a real state.',
      'Prefer `NOT EXISTS` to `NOT IN` with a subquery; they differ as soon as the subquery yields a NULL.',
      'Without `ORDER BY`, any order you see is an accident of the current plan.',
    ],
    misconceptions: [
      { myth: '`WHERE col <> 5` returns every row that is not 5.', reality: 'Rows where `col` is NULL evaluate to UNKNOWN and are dropped too.' },
      { myth: 'A unique check in the service is enough if it runs inside a transaction.', reality: 'Under the default isolation two transactions can both see "no row" and both insert; only a unique constraint closes the race.' },
    ],
    models: ['invariants-first', 'run-it-in-your-head'],
  },
}
