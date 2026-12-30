import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-schema-modeling',
  moduleId: 'b3-m5-schema-design',
  title: 'Modeling relationships and constraints',
  minutes: 30,
  objectives: [
    'Model one-to-one, one-to-many and many-to-many relationships with foreign keys and junction tables',
    'Choose between surrogate and natural keys, and between sequential ids and UUIDs',
    'Let the database enforce invariants with NOT NULL, UNIQUE, CHECK, foreign keys and exclusion constraints',
    'Pick ON DELETE behavior (RESTRICT, CASCADE, SET NULL) deliberately, and index foreign key columns',
    'Recognise polymorphic associations and soft deletes, and what they cost the database\'s ability to protect your data',
  ],
  skills: ['databases', 'architecture', 'backend'],
  glossary: ['sd-normalization', 'sd-composite-index', 'sd-partial-index', 'sd-aggregate', 'sd-read-replica'],
  intro: md(
    "Your Go code checks that an order has a customer before inserting it. So does the admin script someone wrote last year, the data-fix someone ran by hand at 2 a.m., and the new service another team is building. Or rather, the first one does. **Invariants enforced only in application code are enforced only by the code paths that remember to.**",
    "A relational schema is two things at once: a **model** of the domain (which things exist and how they relate) and a set of **constraints** the database checks on every write, from every client, inside the transaction, with no race between the check and the write. A foreign key cannot be bypassed by a buggy goroutine; a `UNIQUE` index cannot lose a race the way \"`SELECT` then `INSERT`\" does.",
    "This lesson is about drawing relationships as tables (one-to-many, many-to-many, the awkward polymorphic ones), choosing keys, and deciding which rules the database should own.",
  ),
  analogy: md(
    "Think of a building's fire code versus a sign saying \"please don't block the exit\". The sign (application validation) works when everyone reads it. The fire code (constraints) is enforced by the building itself: the door physically cannot be locked from the inside.",
    "Foreign keys are the building's wiring diagram: every socket (an `orders.customer_id`) must trace back to a real breaker (a `customers.id`). Pull out a breaker that still feeds sockets and the code says either *refuse* (RESTRICT), *cut those sockets too* (CASCADE), or *mark them disconnected* (SET NULL). You choose which rule per wire, up front.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Run the guided steps to the end. The last three steps join `users` and `orders` on `orders.user_id`: without an index on that foreign key column the inner side is a **Seq Scan over all of orders**, and after `CREATE INDEX orders_user ON orders (user_id)` it becomes an Index Scan touching a handful of pages. PostgreSQL does **not** create that index for you. This is a **simulation**: the lab's mini engine has primary keys and unique indexes but no `FOREIGN KEY`, `CHECK` or `NOT NULL` constraints, so it also shows what a schema *without* them lets through.",
    ),
  },
  internals: md(
    "### Relationships as tables (general theory)",
    "| Relationship | How it is stored | Example |\n|---|---|---|\n| one-to-many | foreign key on the *many* side | `orders.customer_id REFERENCES customers(id)` |\n| one-to-one | foreign key plus `UNIQUE` on it (or share the primary key) | `user_profiles.user_id` is both PK and FK |\n| many-to-many | a **junction table** with two foreign keys and a composite key | `order_items(order_id, product_id, qty)` |\n| hierarchy | a self-referencing foreign key | `employees.manager_id REFERENCES employees(id)` |",
    "A junction table is a real entity, not plumbing: it is where facts about the *pair* live (`qty`, `unit_price`, `added_at`). Its natural primary key is the pair `(order_id, product_id)`, which also forbids adding the same product to one order twice.",
    fence(`CREATE TABLE customers (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE orders (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status      text NOT NULL CHECK (status IN ('open', 'paid', 'shipped', 'cancelled'))
);
CREATE INDEX ON orders (customer_id);          -- not created automatically in PostgreSQL
CREATE TABLE order_items (
  order_id   bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES products(id),
  qty        int    NOT NULL CHECK (qty > 0),
  PRIMARY KEY (order_id, product_id)
);
CREATE INDEX ON order_items (product_id);      -- the PK already covers lookups by order_id`, 'sql'),
    "### Constraints (PostgreSQL, documented behavior)",
    "- **NOT NULL, CHECK, UNIQUE, PRIMARY KEY, FOREIGN KEY and EXCLUDE** are checked on every insert and update. `PRIMARY KEY` = `UNIQUE` + `NOT NULL`. `UNIQUE` and `PRIMARY KEY` are implemented by a unique B-tree index.\n- **NULLs in UNIQUE:** by default two NULLs are *not* equal, so a `UNIQUE` column accepts any number of NULL rows. PostgreSQL 15 added `UNIQUE NULLS NOT DISTINCT` to allow at most one.\n- **CHECK** constraints see only the row being written. A rule that spans rows or tables (\"at most one active subscription per user\") needs a partial unique index (`CREATE UNIQUE INDEX ON subs (user_id) WHERE active`), an exclusion constraint, or a trigger.\n- **Foreign keys:** the referenced columns must have a unique or primary key constraint. PostgreSQL **does not automatically create an index on the referencing column**, so deleting a parent row (or updating its key) scans the child table unless you add one, and joins from parent to children cannot use an index.\n- **ON DELETE / ON UPDATE actions:** `NO ACTION` (the default; error, checked at end of statement or deferred), `RESTRICT` (error, checked immediately), `CASCADE`, `SET NULL`, `SET DEFAULT`.\n- **Deferrable constraints:** `UNIQUE`, `PRIMARY KEY`, `EXCLUDE` and foreign keys can be `DEFERRABLE INITIALLY DEFERRED`, checked at `COMMIT`: useful for swapping two unique values or inserting rows that reference each other.\n- Violations are reported with SQLSTATE codes: `23502` not_null_violation, `23503` foreign_key_violation, `23505` unique_violation, `23514` check_violation. Go drivers expose them, so your code can map a `23505` to *409 Conflict* instead of a 500.",
    "### MySQL / InnoDB differences",
    "- InnoDB **requires an index** on foreign key columns and **creates one automatically** if none exists; PostgreSQL does neither.\n- In InnoDB the table *is* the primary key B-tree (a clustered index), and every secondary index stores the primary key value. A wide or random primary key (e.g. a random UUID string) makes every secondary index larger and scatters inserts across the tree.\n- `CHECK` constraints are enforced since MySQL 8.0.16; earlier versions parsed and silently ignored them.",
    "### Keys: surrogate or natural?",
    "- **Natural key** (`email`, `isbn`, `country_code`): meaningful, but can change (people change email) and may be wide. Changing a natural PK means updating every referencing row.\n- **Surrogate key** (`bigint` identity, UUID): meaningless and stable. Keep the natural key too, as a `UNIQUE` constraint, so duplicates are still impossible.\n- **bigint identity** is compact and insert-friendly (new keys go to the right edge of the B-tree) but reveals counts and order and must be allocated by one database. **Random UUIDv4** can be generated anywhere but spreads inserts randomly across the index. **Time-ordered UUIDs** (UUIDv7, RFC 9562; PostgreSQL 18 added `uuidv7()`) keep the generate-anywhere property with mostly right-edge inserts.",
  ),
  deepDive: md(
    "### Polymorphic associations",
    "\"A comment can belong to a post *or* a photo\" is often modeled as `comments(commentable_type text, commentable_id bigint)`. The database cannot enforce that: no foreign key can point at \"whichever table `commentable_type` names\". Orphans and typos become possible. Alternatives that keep integrity:",
    "- **One nullable FK per parent** plus a CHECK that exactly one is set: `CHECK (num_nonnulls(post_id, photo_id) = 1)`.\n- **A shared supertype table**: `commentables(id)`, with `posts.id` and `photos.id` both referencing it, and `comments.commentable_id REFERENCES commentables(id)`.\n- **Separate tables** (`post_comments`, `photo_comments`) when the two kinds diverge anyway.",
    "### Soft deletes",
    "`deleted_at timestamptz` keeps history, but every query must remember `WHERE deleted_at IS NULL`, `UNIQUE (email)` now blocks re-registering a deleted user's email, and foreign keys still point at \"deleted\" rows. Fix the uniqueness with a partial unique index (`CREATE UNIQUE INDEX ON users (email) WHERE deleted_at IS NULL`), or move deleted rows to an archive table and keep the live table honest.",
    "### Enumerations",
    "A `CHECK (status IN (...))` is easy to extend in a migration; a lookup table (`order_statuses`) with a foreign key lets you attach data to each value; PostgreSQL `ENUM` types are compact, but you can add values and not easily remove them. All three beat a free-text column.",
    "### Exclusion constraints",
    "\"No two bookings for the same room may overlap\" is a cross-row rule a CHECK cannot express. PostgreSQL's `EXCLUDE USING gist (room_id WITH =, during WITH &&)` (with the `btree_gist` extension for the `=` on a scalar) enforces it atomically, without the race of \"check for overlaps, then insert\".",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Constraints live where every writer passes through',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web / mobile', x: 90, y: 200 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 330, y: 200, replicas: 3, config: { validates: 'request shape, auth' } },
            { id: 'admin', kind: 'worker', label: 'Admin scripts / backfills', x: 330, y: 420 },
            { id: 'other', kind: 'microservice', label: 'Billing service', x: 330, y: 70 },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL primary', x: 620, y: 240, replicas: 2, config: { enforces: 'PK, FK, UNIQUE, CHECK, NOT NULL' } },
            { id: 'report', kind: 'postgres', label: 'Reporting replica', x: 880, y: 240, config: { mode: 'read-only hot standby' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 620, y: 470 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql', label: 'INSERT order + items in one tx' },
            { id: 'e3', from: 'other', to: 'db', protocol: 'sql', label: 'UPDATE orders SET status' },
            { id: 'e4', from: 'admin', to: 'db', protocol: 'sql', label: 'ad-hoc fixes' },
            { id: 'e5', from: 'db', to: 'report', protocol: 'tcp', async: true, label: 'WAL stream' },
            { id: 'e6', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'constraint error rates' },
          ],
          flows: [
            {
              id: 'f1', name: 'Order with an unknown product',
              steps: [
                { edge: 'e1', note: 'POST /orders with product_id 999 (deleted yesterday).' },
                { edge: 'e2', note: 'The API validated the JSON, but the product check raced with a delete. The INSERT into order_items hits the foreign key.' },
                { edge: 'e2', reverse: true, note: 'SQLSTATE 23503 foreign_key_violation; the whole transaction rolls back, so no half-written order exists.' },
                { edge: 'e1', reverse: true, note: 'The API maps 23503 to 422 Unprocessable Entity.' },
              ],
            },
            {
              id: 'f2', name: 'A script bypasses the API',
              steps: [
                { edge: 'e4', note: 'A backfill sets status = \'refunded\', a value the API never produces.' },
                { edge: 'e4', reverse: true, note: 'CHECK (status IN (...)) rejects it: the rule holds for every writer, not only the Go service.' },
              ],
            },
            {
              id: 'f3', name: 'Reports read the same constrained data',
              steps: [
                { edge: 'e5', note: 'The replica replays the primary\'s WAL, so it inherits the same valid data; reports can join without defensive orphan checks.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The Go API is one writer among several. Validation in Go gives good error messages early; constraints in PostgreSQL give the guarantee, for every writer, atomically with the write. The reporting replica is a physical copy, so it holds exactly the same constrained data and needs no constraints of its own.",
    ),
  },
  tradeoffs: md(
    "Constraints are cheap insurance, but not free, and not every rule belongs in the database.",
    "- **Foreign keys vs write cost and coupling.** Each FK check is an index lookup on the parent (and takes a `FOR KEY SHARE` row lock on it in PostgreSQL), and deleting a parent checks the children. Across shards or services, FKs are impossible: there you trade integrity for independence and need reconciliation jobs instead.\n- **CASCADE vs RESTRICT.** `CASCADE` is right when children have no meaning without the parent (order items). It is dangerous for anything with independent value (deleting a customer should not silently delete invoices), and a cascade over millions of rows is one long transaction. Default to `RESTRICT`/`NO ACTION` and cascade deliberately.\n- **Database rules vs application rules.** Shape and existence rules (not null, unique, references, ranges) belong in the database. Rules that need external data, change weekly, or need rich messages belong in Go, often *in addition* to a coarse database constraint.\n- **Surrogate vs natural keys.** Surrogates are stable and narrow; natural keys avoid a join and an extra unique index. A random UUID PK costs index locality (worst in InnoDB, where it is also the clustered key); a `bigint` sequence leaks volume and needs one allocator.\n- **Polymorphic convenience vs integrity.** One `(type, id)` pair saves tables and loses foreign keys. Fine for an audit log you only append to; risky for data you join on.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// A tiny model of what the database enforces for you.
// customers 1-* orders, orders *-* products through order_items.

var (
	ErrUnique = errors.New("unique violation")
	ErrFK     = errors.New("foreign key violation")
	ErrCheck  = errors.New("check violation")
)

type Order struct{ ID, CustomerID int }
type Item struct{ OrderID, ProductID, Qty int }

type DB struct {
	emails    map[string]int // UNIQUE (email) -> customer id
	customers map[int]string
	products  map[int]string
	orders    map[int]Order
	items     map[[2]int]Item // PRIMARY KEY (order_id, product_id)
}

func (db *DB) AddCustomer(id int, email string) error {
	if _, dup := db.emails[email]; dup {
		return fmt.Errorf("customers(email=%s): %w", email, ErrUnique)
	}
	db.emails[email], db.customers[id] = id, email
	return nil
}

func (db *DB) AddOrder(o Order) error {
	if _, ok := db.customers[o.CustomerID]; !ok { // REFERENCES customers
		return fmt.Errorf("orders(customer_id=%d): %w", o.CustomerID, ErrFK)
	}
	db.orders[o.ID] = o
	return nil
}

func (db *DB) AddItem(it Item) error {
	if it.Qty <= 0 { // CHECK (qty > 0)
		return fmt.Errorf("order_items(qty=%d): %w", it.Qty, ErrCheck)
	}
	if _, ok := db.orders[it.OrderID]; !ok {
		return fmt.Errorf("order_items(order_id=%d): %w", it.OrderID, ErrFK)
	}
	if _, ok := db.products[it.ProductID]; !ok {
		return fmt.Errorf("order_items(product_id=%d): %w", it.ProductID, ErrFK)
	}
	k := [2]int{it.OrderID, it.ProductID}
	if _, dup := db.items[k]; dup {
		return fmt.Errorf("order_items%v: %w", k, ErrUnique)
	}
	db.items[k] = it
	return nil
}

// DeleteCustomer: orders.customer_id is ON DELETE RESTRICT.
func (db *DB) DeleteCustomer(id int) error {
	for _, o := range db.orders {
		if o.CustomerID == id {
			return fmt.Errorf("customer %d still has order %d: %w", id, o.ID, ErrFK)
		}
	}
	delete(db.emails, db.customers[id])
	delete(db.customers, id)
	return nil
}

// DeleteOrder: order_items.order_id is ON DELETE CASCADE.
func (db *DB) DeleteOrder(id int) int {
	n := 0
	for k := range db.items {
		if k[0] == id {
			delete(db.items, k)
			n++
		}
	}
	delete(db.orders, id)
	return n
}

func main() {
	db := &DB{map[string]int{}, map[int]string{}, map[int]string{1: "pen", 2: "ink"}, map[int]Order{}, map[[2]int]Item{}}
	report := func(what string, err error) {
		switch {
		case err == nil:
			fmt.Printf("ok    %s\\n", what)
		case errors.Is(err, ErrFK), errors.Is(err, ErrUnique), errors.Is(err, ErrCheck):
			fmt.Printf("REJECT %s: %v\\n", what, err)
		}
	}
	report("customer 1", db.AddCustomer(1, "ann@example.com"))
	report("customer 2 same email", db.AddCustomer(2, "ann@example.com"))
	report("order 10 for customer 1", db.AddOrder(Order{10, 1}))
	report("order 11 for customer 9", db.AddOrder(Order{11, 9}))
	report("item (10,1) qty 2", db.AddItem(Item{10, 1, 2}))
	report("item (10,2) qty 1", db.AddItem(Item{10, 2, 1}))
	report("item (10,1) again", db.AddItem(Item{10, 1, 5}))
	report("item (10,2) qty 0", db.AddItem(Item{10, 2, 0}))
	report("delete customer 1", db.DeleteCustomer(1))
	fmt.Printf("ok    delete order 10 (cascaded %d items)\\n", db.DeleteOrder(10))
	report("delete customer 1", db.DeleteCustomer(1))
}`,
    expectedOutput: `ok    customer 1
REJECT customer 2 same email: customers(email=ann@example.com): unique violation
ok    order 10 for customer 1
REJECT order 11 for customer 9: orders(customer_id=9): foreign key violation
ok    item (10,1) qty 2
ok    item (10,2) qty 1
REJECT item (10,1) again: order_items[10 1]: unique violation
REJECT item (10,2) qty 0: order_items(qty=0): check violation
REJECT delete customer 1: customer 1 still has order 10: foreign key violation
ok    delete order 10 (cascaded 2 items)
ok    delete customer 1`,
  },
  walkthrough: [
    { lines: [11, 15], text: "Three sentinel errors stand in for SQLSTATE classes `23505` (unique), `23503` (foreign key) and `23514` (check). Real drivers return a typed error carrying the code; you test it the same way, with `errors.Is` / `errors.As`." },
    { lines: [17, 26], text: "The \"tables\". `emails` plays the unique index behind `UNIQUE (email)`. `items` is keyed by the pair `{order_id, product_id}`: the junction table's composite primary key, so one product appears at most once per order." },
    { lines: [28, 42], text: "`AddCustomer` checks uniqueness, `AddOrder` checks that the referenced customer exists. A real database does both inside the insert's transaction, so there is no window where another session can slip in between the check and the write." },
    { lines: [44, 61], text: "`AddItem` checks the row-local rule (`qty > 0`, a CHECK), both foreign keys, then the composite primary key. Order does not matter to the outcome, only to which error is reported first." },
    { lines: [63, 85], text: "The two delete rules. Customers with orders cannot be deleted (RESTRICT: the error leaves everything unchanged). Deleting an order removes its items (CASCADE). Note `DeleteCustomer` loops over **all** orders to find children: that is exactly the scan PostgreSQL does on the child table when the FK column has no index." },
    { lines: [87, 108], text: "The script: a duplicate email, an order for a missing customer, a duplicate line item and a zero quantity are all rejected. Deleting customer 1 fails while order 10 exists; deleting the order cascades to its 2 items, and then the customer delete succeeds." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "See what a schema **without** constraints lets through, then add the one constraint the lab supports. Run these in session A (the lab's tables have primary keys only):",
      "1. `DELETE FROM users WHERE id = 7`, then `SELECT COUNT(*) FROM orders WHERE user_id = 7`. **Expect:** the user is gone but 2 orders still point at it: orphans. With `REFERENCES users(id)` PostgreSQL would have refused the delete (or cascaded it).\n2. `INSERT INTO orders VALUES (3001, 99999, 10)`. **Expect:** `INSERT 0 1`, an order for a user that never existed. A foreign key would raise `23503`.\n3. Note the `pagesRead` of step 1's count: about 300, the whole orders table. That is what every parent delete would cost with an unindexed FK column.\n4. `CREATE UNIQUE INDEX users_name ON users (name)`, then `INSERT INTO users VALUES (2001, 'user1', 'Oslo', 30)`. **Expect:** `duplicate key value violates unique constraint \"users_name\"` with SQLSTATE 23505: the database, not your code, guarantees uniqueness.",
      "Question: if your Go service checked \"does a user named user1 exist?\" with a `SELECT` and then inserted, what happens when two requests do that at the same moment under READ COMMITTED? (Both see no row, both insert. Only the unique index stops the second.)",
    ),
  },
  production: md(
    "- **Index every foreign key column** you delete or join through (in PostgreSQL); InnoDB does it for you. A query over `pg_constraint` finds FKs without a matching index; run it in CI against your migrated schema.\n- **Map constraint errors to API errors.** With pgx, `errors.As(err, &pgErr)` and switch on `pgErr.Code` (`23505` → 409 Conflict, `23503` → 422/404). Log the constraint name (`pgErr.ConstraintName`); name your constraints so the logs are readable.\n- **Use the database for races.** \"Insert if not exists\" is `INSERT ... ON CONFLICT DO NOTHING` (PostgreSQL) or `INSERT IGNORE` / `ON DUPLICATE KEY UPDATE` (MySQL) against a unique index, not a `SELECT` followed by an `INSERT`.\n- **Adding constraints to live tables** takes locks and may scan: add foreign keys and CHECKs as `NOT VALID`, then `VALIDATE CONSTRAINT` separately (see the zero-downtime migrations lesson).\n- **Big cascades** delete in one transaction and hold locks for its duration. For large parents, delete children in batches first, or archive instead of deleting.\n- **Reporting replicas** inherit the primary's constraints automatically; logical replicas and data warehouses do not, so add checks or reconciliation there.",
  ),
  mistakes: [
    {
      title: 'Check-then-insert in application code instead of a UNIQUE constraint',
      wrong: `var n int
db.QueryRowContext(ctx, "SELECT count(*) FROM users WHERE email = $1", email).Scan(&n)
if n == 0 {
	_, err = db.ExecContext(ctx, "INSERT INTO users (email) VALUES ($1)", email)
}`,
      right: `-- schema
ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);
-- Go: just insert, and handle SQLSTATE 23505 as "already registered"
INSERT INTO users (email) VALUES ($1);
-- or skip the error: ON CONFLICT (email) DO NOTHING, then RowsAffected() == 0 means taken
INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO NOTHING;`,
      explanation: "Two concurrent requests both see `n == 0` and both insert. Under READ COMMITTED (PostgreSQL's default) nothing stops them; even REPEATABLE READ (PostgreSQL's, or MySQL's default) does not, because neither transaction modified a row the other read. A unique index makes the second insert fail or wait, every time, for every writer.",
    },
    {
      title: 'Foreign key without an index on the referencing column (PostgreSQL)',
      wrong: `CREATE TABLE orders (
  id bigint PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id)
);`,
      right: `CREATE TABLE orders (
  id bigint PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id)
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);`,
      explanation: "PostgreSQL does not index the referencing column. Every `DELETE FROM customers` must check `orders` for children with a sequential scan, and \"orders of customer X\" queries scan too. On a large table a single customer delete can take seconds while holding locks. (InnoDB creates this index automatically.)",
    },
    {
      title: 'Polymorphic (type, id) columns that no foreign key can protect',
      wrong: `CREATE TABLE comments (
  id bigint PRIMARY KEY,
  commentable_type text,   -- 'post' or 'photo'
  commentable_id   bigint, -- no REFERENCES possible
  body text
);`,
      right: `CREATE TABLE comments (
  id bigint PRIMARY KEY,
  post_id  bigint REFERENCES posts(id)  ON DELETE CASCADE,
  photo_id bigint REFERENCES photos(id) ON DELETE CASCADE,
  body text NOT NULL,
  CHECK (num_nonnulls(post_id, photo_id) = 1)
);`,
      explanation: "With `(type, id)` the database cannot check that the parent exists, so deleting a post leaves orphan comments and a typo like `'Post'` is accepted. One nullable FK per parent kind plus a CHECK keeps referential integrity and cascades.",
    },
    {
      title: 'CASCADE on data with independent value',
      wrong: `invoices.customer_id bigint REFERENCES customers(id) ON DELETE CASCADE`,
      right: `invoices.customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE RESTRICT
-- deleting a customer becomes an explicit, reviewed process (anonymise, archive)`,
      explanation: "A support agent deleting a duplicate customer silently deletes years of invoices you are legally required to keep. Use CASCADE for children that have no meaning without the parent (line items, tag links), RESTRICT for everything else.",
    },
  ],
  bestPractices: [
    "Put every invariant the database can check into the schema: NOT NULL by default, UNIQUE on natural keys, CHECK on ranges and enums, foreign keys on every reference.",
    "Use a surrogate primary key for stability, and keep the natural key as a UNIQUE constraint so duplicates stay impossible.",
    "Give junction tables a composite primary key on the pair, and index the second column separately for reverse lookups.",
    "Index foreign key columns in PostgreSQL; choose ON DELETE behavior per relationship and default to RESTRICT.",
    "Name constraints and translate their SQLSTATE codes into API errors in one place in your Go repository layer.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Students take many courses and courses have many students. What schema models this with full referential integrity?",
      options: [
        "A `course_ids int[]` array column on `students`",
        "`enrollments(student_id REFERENCES students, course_id REFERENCES courses, PRIMARY KEY (student_id, course_id))`",
        "A `student_id` column on `courses`",
        "`enrollments(owner_type text, owner_id bigint)`",
      ],
      answer: 1,
      explanation: "Many-to-many needs a junction table with a foreign key to each side; the composite primary key forbids duplicate enrollments and can hold per-pair facts (grade, enrolled_at). An array column cannot carry foreign keys, and a single FK on `courses` only models one-to-many.",
    },
    {
      kind: 'predict',
      prompt: "PostgreSQL's default `UNIQUE` treats NULLs as distinct; `UNIQUE NULLS NOT DISTINCT` (PostgreSQL 15+) allows at most one NULL. This model counts accepted inserts under each rule. What does it print?",
      code: `package main

import "fmt"

// insertAll applies UNIQUE(email) and returns how many rows were accepted.
// nullsDistinct=true is PostgreSQL's default: a NULL never equals anything.
func insertAll(emails []*string, nullsDistinct bool) int {
	seen := map[string]bool{}
	nulls, ok := 0, 0
	for _, e := range emails {
		if e == nil {
			if !nullsDistinct && nulls > 0 {
				continue
			}
			nulls++
			ok++
			continue
		}
		if seen[*e] {
			continue
		}
		seen[*e] = true
		ok++
	}
	return ok
}

func main() {
	a, b := "a@x.io", "a@x.io"
	rows := []*string{&a, nil, nil, &b, nil}
	fmt.Println(insertAll(rows, true), insertAll(rows, false))
}`,
      answer: `4 2`,
      explanation: "With NULLS DISTINCT, the duplicate `a@x.io` is rejected but all three NULLs are accepted: 4. With NULLS NOT DISTINCT only the first NULL is accepted: 2. If \"optional but unique when present\" is what you want, the default is right; add NOT NULL if the value is required.",
    },
    {
      kind: 'mcq',
      prompt: "You add `orders.customer_id REFERENCES customers(id)` in **PostgreSQL** and nothing else. What happens when you `DELETE` a customer from a 50-million-row `orders` table?",
      options: [
        "PostgreSQL uses the index it created for the foreign key",
        "PostgreSQL must find referencing orders without an index on `orders.customer_id`, typically a sequential scan",
        "The delete is always rejected",
        "Foreign keys are not checked on delete",
      ],
      answer: 1,
      explanation: "PostgreSQL requires an index on the *referenced* side (the primary key) but does not create one on the *referencing* column. Each parent delete has to look for children, scanning `orders` unless you add `CREATE INDEX ON orders (customer_id)`. MySQL/InnoDB, by contrast, creates that index automatically.",
    },
    {
      kind: 'findbug',
      prompt: "This schema should allow a user to delete their account and later re-register with the same email (accounts are soft-deleted). Click the line that prevents it.",
      code: `CREATE TABLE users (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      text NOT NULL,
  deleted_at timestamptz,
  CONSTRAINT users_email_key UNIQUE (email)
);`,
      bugLines: [5],
      explanation: "A plain `UNIQUE (email)` still counts the soft-deleted row, so re-registering fails with 23505. Use a partial unique index over live rows only: `CREATE UNIQUE INDEX users_email_live ON users (email) WHERE deleted_at IS NULL`.",
    },
  ],
  exercises: [
    {
      id: 'b3-schema-junction-rules',
      title: 'Enforce a junction table\'s rules',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Model the many-to-many table `post_tags` the way PostgreSQL would enforce it. Implement three methods on `Store`:",
        "- `Tag(postID, tagID)` inserts the pair. Return an error wrapping `ErrForeignKey` if the post or the tag does not exist, or wrapping `ErrUnique` if the pair is already present (composite primary key). A rejected insert must not change anything.\n- `DeletePost(postID)` deletes the post and, **ON DELETE CASCADE**, every `post_tags` row for it; return how many rows were removed.\n- `DeleteTag(tagID)` is **ON DELETE RESTRICT**: if any `post_tags` row uses the tag, delete nothing and return an error wrapping `ErrForeignKey`; otherwise delete the tag.",
        "Tests use `errors.Is`, so wrap with `fmt.Errorf(\"...: %w\", ErrX)`.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// Sentinel errors, like the SQLSTATE classes a driver reports
// (23503 foreign_key_violation, 23505 unique_violation).
var (
	ErrForeignKey = errors.New("foreign key violation")
	ErrUnique     = errors.New("unique violation")
)

// Store models three tables:
//
//	posts(id PRIMARY KEY)
//	tags(id PRIMARY KEY)
//	post_tags(post_id REFERENCES posts ON DELETE CASCADE,
//	          tag_id  REFERENCES tags   ON DELETE RESTRICT,
//	          PRIMARY KEY (post_id, tag_id))
type Store struct {
	Posts    map[int]bool
	Tags     map[int]bool
	PostTags map[[2]int]bool // key: {postID, tagID}
}

func NewStore() *Store {
	return &Store{Posts: map[int]bool{}, Tags: map[int]bool{}, PostTags: map[[2]int]bool{}}
}

// Tag inserts the row (postID, tagID) into post_tags.
// It returns an error wrapping ErrForeignKey if the post or the tag does not
// exist, or wrapping ErrUnique if the pair is already present.
func (s *Store) Tag(postID, tagID int) error {
	// TODO
	return nil
}

// DeletePost deletes the post and (ON DELETE CASCADE) every post_tags row
// that references it. It returns how many post_tags rows were removed.
func (s *Store) DeletePost(postID int) int {
	// TODO
	return 0
}

// DeleteTag deletes the tag, unless (ON DELETE RESTRICT) a post_tags row still
// references it: then it deletes nothing and returns an error wrapping ErrForeignKey.
func (s *Store) DeleteTag(tagID int) error {
	// TODO
	return nil
}

func main() {
	s := NewStore()
	s.Posts[1], s.Tags[7] = true, true
	fmt.Println(s.Tag(1, 7), s.Tag(1, 7), s.Tag(2, 7))
	fmt.Println(s.DeleteTag(7), s.DeletePost(1), s.DeleteTag(7))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// Sentinel errors, like the SQLSTATE classes a driver reports
// (23503 foreign_key_violation, 23505 unique_violation).
var (
	ErrForeignKey = errors.New("foreign key violation")
	ErrUnique     = errors.New("unique violation")
)

// Store models three tables:
//
//	posts(id PRIMARY KEY)
//	tags(id PRIMARY KEY)
//	post_tags(post_id REFERENCES posts ON DELETE CASCADE,
//	          tag_id  REFERENCES tags   ON DELETE RESTRICT,
//	          PRIMARY KEY (post_id, tag_id))
type Store struct {
	Posts    map[int]bool
	Tags     map[int]bool
	PostTags map[[2]int]bool // key: {postID, tagID}
}

func NewStore() *Store {
	return &Store{Posts: map[int]bool{}, Tags: map[int]bool{}, PostTags: map[[2]int]bool{}}
}

// Tag inserts the row (postID, tagID) into post_tags.
// It returns an error wrapping ErrForeignKey if the post or the tag does not
// exist, or wrapping ErrUnique if the pair is already present.
func (s *Store) Tag(postID, tagID int) error {
	if !s.Posts[postID] {
		return fmt.Errorf("post_tags.post_id=%d: %w", postID, ErrForeignKey)
	}
	if !s.Tags[tagID] {
		return fmt.Errorf("post_tags.tag_id=%d: %w", tagID, ErrForeignKey)
	}
	k := [2]int{postID, tagID}
	if s.PostTags[k] {
		return fmt.Errorf("post_tags%v: %w", k, ErrUnique)
	}
	s.PostTags[k] = true
	return nil
}

// DeletePost deletes the post and (ON DELETE CASCADE) every post_tags row
// that references it. It returns how many post_tags rows were removed.
func (s *Store) DeletePost(postID int) int {
	n := 0
	for k := range s.PostTags {
		if k[0] == postID {
			delete(s.PostTags, k)
			n++
		}
	}
	delete(s.Posts, postID)
	return n
}

// DeleteTag deletes the tag, unless (ON DELETE RESTRICT) a post_tags row still
// references it: then it deletes nothing and returns an error wrapping ErrForeignKey.
func (s *Store) DeleteTag(tagID int) error {
	for k := range s.PostTags {
		if k[1] == tagID {
			return fmt.Errorf("tag %d is still used by post %d: %w", tagID, k[0], ErrForeignKey)
		}
	}
	delete(s.Tags, tagID)
	return nil
}

func main() {
	s := NewStore()
	s.Posts[1], s.Tags[7] = true, true
	fmt.Println(s.Tag(1, 7), s.Tag(1, 7), s.Tag(2, 7))
	fmt.Println(s.DeleteTag(7), s.DeletePost(1), s.DeleteTag(7))
}`,
      hints: [
        "Check the foreign keys first (`!s.Posts[postID]`, `!s.Tags[tagID]`), then the composite key `[2]int{postID, tagID}`; only then insert.",
        "Deleting map entries while ranging over the same map is allowed in Go, so `for k := range s.PostTags { if k[0] == postID { delete(s.PostTags, k); n++ } }` works for CASCADE.",
        "For RESTRICT, return the wrapped error as soon as you find a row with `k[1] == tagID`, before deleting anything.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func TestTag(t *testing.T) {
	s := NewStore()
	s.Posts[1], s.Posts[2], s.Tags[7], s.Tags[8] = true, true, true, true
	if err := s.Tag(1, 7); err != nil {
		t.Fatalf("Tag(1, 7) = %v, want nil", err)
	}
	if err := s.Tag(1, 7); !errors.Is(err, ErrUnique) {
		t.Errorf("second Tag(1, 7) = %v, want an error wrapping ErrUnique", err)
	}
	if err := s.Tag(3, 7); !errors.Is(err, ErrForeignKey) {
		t.Errorf("Tag(3, 7) with no post 3 = %v, want an error wrapping ErrForeignKey", err)
	}
	if err := s.Tag(1, 9); !errors.Is(err, ErrForeignKey) {
		t.Errorf("Tag(1, 9) with no tag 9 = %v, want an error wrapping ErrForeignKey", err)
	}
	if len(s.PostTags) != 1 {
		t.Errorf("rejected inserts must not add rows: post_tags has %d rows, want 1", len(s.PostTags))
	}
	if err := s.Tag(2, 7); err != nil {
		t.Errorf("Tag(2, 7) = %v, want nil (same tag on another post is fine)", err)
	}
	if err := s.Tag(1, 8); err != nil {
		t.Errorf("Tag(1, 8) = %v, want nil", err)
	}
}

func TestDeleteRules(t *testing.T) {
	s := NewStore()
	s.Posts[1], s.Posts[2], s.Tags[7], s.Tags[8] = true, true, true, true
	for _, p := range [][2]int{{1, 7}, {1, 8}, {2, 7}} {
		if err := s.Tag(p[0], p[1]); err != nil {
			t.Fatalf("Tag(%d, %d) = %v", p[0], p[1], err)
		}
	}
	if err := s.DeleteTag(7); !errors.Is(err, ErrForeignKey) {
		t.Errorf("DeleteTag(7) while used = %v, want an error wrapping ErrForeignKey (RESTRICT)", err)
	}
	if !s.Tags[7] {
		t.Errorf("a restricted delete must leave the tag in place")
	}
	if n := s.DeletePost(1); n != 2 {
		t.Errorf("DeletePost(1) removed %d post_tags rows, want 2 (CASCADE)", n)
	}
	if s.Posts[1] {
		t.Errorf("post 1 still exists after DeletePost")
	}
	if !s.PostTags[[2]int{2, 7}] || len(s.PostTags) != 1 {
		t.Errorf("post_tags = %v, want only {2 7} left", s.PostTags)
	}
	if err := s.DeleteTag(8); err != nil {
		t.Errorf("DeleteTag(8) after its only post was deleted = %v, want nil", err)
	}
	if s.Tags[8] {
		t.Errorf("tag 8 still exists after DeleteTag")
	}
}` },
      expectedOutputDescription: "`TestTag` and `TestDeleteRules` pass: foreign keys, the composite key, CASCADE and RESTRICT all behave like PostgreSQL.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL's documentation** spells out that a foreign key does not create an index on the referencing columns and recommends one when deletes of referenced rows or updates of their keys are common ([Constraints, Foreign keys](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-FK)).\n- **MySQL** takes the opposite default: InnoDB requires an index on foreign key columns and creates it if you did not ([FOREIGN KEY constraints](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html)).\n- **Rails-style polymorphic associations** (`*_type` + `*_id` columns) are a widespread pattern in ORMs precisely because they are convenient; the cost is that integrity moves into application code. Teams that need integrity use the one-FK-per-parent or supertype designs shown above.\n- **UUIDv7** was standardised in [RFC 9562](https://www.rfc-editor.org/rfc/rfc9562) (2024) to give time-ordered, decentralised ids that index well; PostgreSQL 18 ships a `uuidv7()` function.",
  ),
  goConnection: {
    lessons: ['l5-sql-schema', 'l5-repository', 'l2-errors-is-as', 'l2-sentinel-errors', 'l5-database-sql-pitfalls'],
    note: md(
      "Two Go skills carry this lesson. First, **errors**: the database reports violations as error values with a SQLSTATE code, and your repository layer turns them into domain errors (`ErrEmailTaken`) with `errors.As` on the driver's error type, wrapping with `%w` so handlers can use `errors.Is` (`l2-errors-is-as`, `l2-sentinel-errors`). Second, **schema as code**: the `CREATE TABLE` statements live in migrations next to the Go code (`l5-sql-schema`), and the repository (`l5-repository`) is the one place that knows the constraint names.",
      "Keep request validation in Go too: it gives users a clear message before a round-trip. Just do not let it be the only line of defence.",
    ),
  },
  summary: [
    "One-to-many is a foreign key on the many side; many-to-many is a junction table with two foreign keys and a composite primary key.",
    "Constraints (NOT NULL, UNIQUE, CHECK, FK, EXCLUDE) hold for every writer and close the race in check-then-insert code.",
    "PostgreSQL does not index foreign key columns for you; InnoDB does. Index them for parent deletes and joins.",
    "Choose ON DELETE per relationship: CASCADE for dependent children, RESTRICT for anything with independent value.",
    "Polymorphic (type, id) columns and soft deletes weaken what the database can enforce; use per-parent FKs and partial unique indexes instead.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Constraints', url: 'https://www.postgresql.org/docs/current/ddl-constraints.html', kind: 'official' },
    { title: 'PostgreSQL: Identity columns', url: 'https://www.postgresql.org/docs/current/ddl-identity-columns.html', kind: 'official' },
    { title: 'PostgreSQL: Error codes (SQLSTATE)', url: 'https://www.postgresql.org/docs/current/errcodes-appendix.html', kind: 'official' },
    { title: 'MySQL 8.4: FOREIGN KEY constraints', url: 'https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html', kind: 'official' },
    { title: 'RFC 9562: Universally Unique IDentifiers (UUIDs)', url: 'https://www.rfc-editor.org/rfc/rfc9562', kind: 'spec' },
  ],
  thinking: {
    model: 'A schema is a contract that outlives every service that uses it. Each foreign key, unique constraint and ON DELETE rule is a sentence about the business ("an order belongs to exactly one customer") that the database will enforce for every writer, forever.',
    questions: [
      'What is the cardinality of each relationship, and which side holds the foreign key?',
      'What uniqueness rules does the business have, including conditional ones such as "one active subscription"?',
      'When a parent is deleted, should children go with it, block the delete, or be orphaned?',
      'Are the foreign key columns indexed so parent deletes and joins do not scan?',
      'Am I using a pattern (polymorphic ids, soft deletes) that the database cannot protect?',
    ],
    approach: [
      'Sketch entities and relationships, writing each relationship as a sentence with its cardinality.',
      'Translate: foreign key on the many side, junction table with a composite primary key for many-to-many.',
      'Encode every rule you can as NOT NULL, UNIQUE, CHECK, foreign key or exclusion constraint.',
      'Choose ON DELETE per relationship by asking whether the child has value without the parent.',
      'Index referencing columns (PostgreSQL does not do it for you) and pick key types (sequential or UUID) for your insert pattern.',
    ],
    rulesOfThumb: [
      'Use surrogate keys for identity and add UNIQUE constraints on natural keys.',
      'CASCADE for parts of a whole (order lines); RESTRICT for anything with independent value (invoices, payments).',
      'Prefer one foreign key column per parent type to a polymorphic (type, id) pair.',
      'With soft deletes, make uniqueness a partial index over non-deleted rows.',
    ],
    misconceptions: [
      { myth: 'Foreign keys are slow, so serious systems skip them.', reality: 'The check is usually a cheap index lookup; the bigger risk is the orphaned and inconsistent data you get without them.' },
    ],
    models: ['invariants-first', 'data-outlives-code', 'boundaries-and-contracts'],
  },
}
