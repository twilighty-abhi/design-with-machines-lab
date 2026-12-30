import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-schema-normalization',
  moduleId: 'b3-m5-schema-design',
  title: 'Normalization and denormalization',
  minutes: 25,
  objectives: [
    'Recognise update, insert and delete anomalies and trace them to functional dependencies',
    'Apply 1NF, 2NF, 3NF and BCNF to a schema, and check that a decomposition is lossless',
    'Tell denormalization apart from recording a historical fact (such as the price paid)',
    'Denormalize deliberately with a named mechanism that keeps copies correct: same-transaction updates, triggers, materialized views, generated columns or derived read models',
    'Compute attribute closures and test lossless joins in Go',
  ],
  skills: ['databases', 'architecture', 'data-structures'],
  glossary: ['sd-normalization', 'sd-denormalization', 'sd-acid', 'sd-cqrs', 'sd-cdc', 'sd-read-replica'],
  intro: md(
    "Put customers and their orders in one wide table and it works, until a customer changes their email. Now the email is stored on 40 order rows, and an `UPDATE ... WHERE order_id = $1` changes one of them. The database now holds two different emails for the same customer, and no query can tell which is right. That is an **update anomaly**.",
    "**Normalization** is the discipline of storing each fact once, in the table whose key it depends on, so that anomalies like this cannot happen. Its tool is the **functional dependency**: *customer_id determines email*. If a fact depends on something other than the table's key, it belongs in another table.",
    "**Denormalization** is the deliberate reverse: storing a fact twice to make some reads cheaper. It is legitimate engineering, but only when you name the mechanism that keeps the copies in sync and accept its cost. The default is normalized; every copy needs a reason.",
  ),
  analogy: md(
    "A company keeps each employee's phone number on the HR record. If instead every project sheet, meeting note and badge printout carried its own copy, a new number would mean hunting down every sheet, and someone would always find an old one.",
    "Yet the receptionist keeps a printed phone list at the desk because looking up HR for every call is slow. That is denormalization: fine, as long as someone reprints the list whenever HR changes (the sync mechanism) and everyone knows the list can be a day old.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    caption: md(
      "Normalized data is put back together by joins. Step through the guided scenario to the joins at the end: `orders JOIN users ON o.user_id = u.id` runs as a nested loop that looks each user up through `users_pkey`, and the lookup from users to orders only becomes cheap once you index the foreign key column `orders.user_id`. That is the read-side cost of normalization, and usually it is small when keys are indexed. A **simulation** with a toy cost model.",
    ),
  },
  internals: md(
    "### Functional dependencies and keys",
    "`X -> Y` (X determines Y) means: any two rows that agree on X agree on Y. Dependencies are facts about the **domain** (one email per customer), not about whatever rows happen to be in the table today; data can only *refute* a dependency, never prove it. A **candidate key** is a minimal set of columns that determines every column. The **closure** of a column set is everything it determines, found by applying dependencies until nothing new is added: if the closure is every column, the set is a key.",
    "### The normal forms, by example",
    "Start with one table for order lines:",
    fence(`order_lines(order_id, product_id, quantity, customer_id, email, product_name, price)
key: (order_id, product_id)
FDs: order_id -> customer_id     customer_id -> email
     product_id -> product_name, price
     (order_id, product_id) -> quantity`, 'text'),
    "- **1NF**: every column holds one value from its domain; no repeating groups like `product1, product2, ...` or comma-separated lists. (PostgreSQL arrays and `jsonb` are allowed by the database; they are fine for values you read and write as a whole, and a 1NF problem when you query or constrain their elements.)\n- **2NF**: no non-key column depends on **part** of a composite key. `product_name` and `price` depend only on `product_id`, `customer_id` only on `order_id`: move them out.\n- **3NF**: no non-key column depends on another non-key column. `email` depends on `customer_id`, which depends on `order_id` (a transitive dependency): move `email` to `customers`.\n- **BCNF**: every determinant is a candidate key. It differs from 3NF only in unusual cases with overlapping candidate keys.",
    "The result:",
    fence(`customers(customer_id PK, email UNIQUE)
orders(order_id PK, customer_id FK -> customers)
products(product_id PK, product_name, price)
order_lines(order_id FK, product_id FK, quantity, unit_price,  PK (order_id, product_id))`, 'text'),
    "### Lossless decomposition",
    "Splitting a table is only safe if joining the parts gives back exactly the original rows. That is guaranteed when the shared columns are a key of at least one part (here `customer_id` is the key of `customers`). Split on a column that is not a key, such as `city`, and the join pairs rows that never belonged together: **spurious rows**. The exercise below tests this.",
    "### History is not duplication",
    "`order_lines.unit_price` looks like a copy of `products.price`, but it is a different fact: **the price this customer paid**, which must not change when the catalogue price does. Likewise a shipping address captured at checkout. Referencing the current product price would be a modelling bug. Ask of each \"duplicate\": is it the same fact, or the same fact *at a different time*?",
    "### Denormalization mechanisms",
    "- **Update both copies in the same transaction**: e.g. increment `posts.comment_count` in the transaction that inserts the comment. Correct under concurrency if the increment is `SET comment_count = comment_count + 1` (a row lock serialises writers), but every comment now contends on the post's row.\n- **Triggers**: the database maintains the copy; harder to see and test, but no code path can forget it.\n- **Generated columns**: values computed from the same row. PostgreSQL supports `STORED` and, since PostgreSQL 18, `VIRTUAL` (now the default kind); MySQL supports both, with `VIRTUAL` as its default.\n- **Materialized views** (PostgreSQL): a stored query result, refreshed explicitly with `REFRESH MATERIALIZED VIEW`, which may be stale between refreshes. `CONCURRENTLY` avoids blocking readers but needs a unique index on the view. MySQL has no materialized views; teams use summary tables maintained by jobs or triggers.\n- **Derived read models** fed by change data capture or events (CQRS): a search index, a reporting database, a cache. Eventually consistent by design.",
  ),
  deepDive: md(
    "### Insert and delete anomalies",
    "In the wide `order_lines` table you cannot record a new product until someone orders it (**insert anomaly**: no key value to hang it on), and deleting the last order line for a product forgets its name and price (**delete anomaly**). Both disappear in the normalized design because products have their own table.",
    "### Beyond BCNF",
    "4NF and 5NF deal with multi-valued and join dependencies: for example `(employee, skill, language)` where skills and languages are independent of each other, so storing them in one table forces every combination. You rarely need the theory; the smell is a table whose rows are a cross product of independent lists. William Kent's *A Simple Guide to Five Normal Forms* explains all of them with small examples.",
    "### Surrogate keys do not normalize for you",
    "Adding `id bigserial PRIMARY KEY` to a wide table does not remove its anomalies: the dependencies `customer_id -> email` are still there. Normal forms are about dependencies on **every** candidate key, natural or surrogate. Declare the natural uniqueness too (`UNIQUE (order_id, product_id)`), or duplicates slip in.",
    "### Analytics schemas are denormalized on purpose",
    "Data warehouses often use a **star schema**: a large fact table (one row per sale) with foreign keys to small, denormalized dimension tables (date, product, store). It suits scans and aggregations over history, is loaded in batches, and is not where you enforce business rules. OLTP schemas and analytics schemas answer different questions.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Normalized source of truth, denormalized read models',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shop clients', x: 90, y: 260 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 280, y: 260, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'OLTP primary (3NF)', x: 500, y: 260, config: { tables: 'customers, orders, order_lines, products' } },
            { id: 'replica', kind: 'postgres', label: 'Read replica (same schema)', x: 500, y: 470, config: { use: 'dashboards, heavy reads' } },
            { id: 'cdc', kind: 'kafka', label: 'Change events (CDC)', x: 700, y: 140, replicas: 3 },
            { id: 'worker', kind: 'worker', label: 'Projector', x: 880, y: 140 },
            { id: 'report', kind: 'postgres', label: 'Reporting DB (star schema)', x: 880, y: 330, config: { model: 'fact_sales + dimensions' } },
            { id: 'bi', kind: 'client', label: 'Analysts / BI', x: 880, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'pg', protocol: 'sql', label: 'normalized writes' },
            { id: 'e3', from: 'pg', to: 'replica', protocol: 'tcp', async: true, label: 'WAL streaming' },
            { id: 'e4', from: 'pg', to: 'cdc', protocol: 'kafka', async: true, label: 'logical decoding' },
            { id: 'e5', from: 'cdc', to: 'worker', protocol: 'kafka', async: true },
            { id: 'e6', from: 'worker', to: 'report', protocol: 'sql', label: 'upsert denormalized rows' },
            { id: 'e7', from: 'bi', to: 'report', protocol: 'sql', label: 'aggregations' },
          ],
          flows: [
            {
              id: 'f1', name: 'Customer changes their email',
              steps: [
                { edge: 'e1', note: 'PATCH /customers/7 with a new email.' },
                { edge: 'e2', note: 'One UPDATE on one customers row. Every order sees the new email through the join; no anomaly is possible.' },
                { edge: 'e3', note: 'The replica replays the same change shortly after: same schema, slightly behind.' },
                { edge: 'e4', note: 'The change is also published as an event.' },
                { edge: 'e5' },
                { edge: 'e6', note: 'The projector rewrites the denormalized rows that carry the email in the reporting DB. Until it does, reports show the old email: a known, bounded staleness.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Keep the system of record normalized and let denormalized copies be **derived** from it, each with an explicit sync mechanism and staleness: the replica (seconds behind, same schema), and the reporting database (rebuilt from change events into a shape that suits aggregations). If a copy is wrong, you can rebuild it from the source of truth.",
    ),
  },
  tradeoffs: md(
    "Normalization buys correctness and cheap writes; denormalization buys cheaper reads. The question is always which reads, how much cheaper, and who keeps the copy correct.",
    "- **Normalized**: each fact written once, constraints (`UNIQUE`, foreign keys) can enforce the rules, schema changes are local. Cost: reads join several tables. With indexed keys, joining a few tables for one entity is typically cheap; joins over millions of rows for a dashboard are not.\n- **Same-transaction denormalization** (counters, totals): always consistent, but adds write work and row-lock contention on the hot row (a viral post's counter).\n- **Materialized views / summary tables**: cheap reads, explicit staleness between refreshes, refresh cost proportional to the query.\n- **Read models via events or CDC**: scale reads independently and use a different store (search, cache, warehouse); eventually consistent, and you own the pipeline, its lag and its replays.\n- **Document-style aggregates** (a `jsonb` column, or a document database) fit data always read and written as one unit; they fit poorly when parts are queried, updated or referenced independently.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Row is one row of a table: column name -> value.
type Row map[string]string

func key(r Row, cols []string) string {
	parts := make([]string, len(cols))
	for i, c := range cols {
		parts[i] = r[c]
	}
	return strings.Join(parts, "|")
}

// violations returns the lhs values for which the functional dependency
// lhs -> rhs fails: the same lhs value appears with different rhs values.
func violations(rows []Row, lhs []string, rhs string) []string {
	seen := map[string]string{}
	bad := map[string]bool{}
	for _, r := range rows {
		k := key(r, lhs)
		if v, ok := seen[k]; ok && v != r[rhs] {
			bad[k] = true
		}
		seen[k] = r[rhs]
	}
	var out []string
	for k := range bad {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// project returns the distinct rows of cols: SELECT DISTINCT cols FROM rows.
func project(rows []Row, cols []string) []Row {
	var out []Row
	seen := map[string]bool{}
	for _, r := range rows {
		k := key(r, cols)
		if seen[k] {
			continue
		}
		seen[k] = true
		p := Row{}
		for _, c := range cols {
			p[c] = r[c]
		}
		out = append(out, p)
	}
	return out
}

func main() {
	// One wide table: the customer's email is repeated on every order.
	orders := []Row{
		{"order_id": "1", "customer_id": "7", "email": "ann@old.example", "total": "30"},
		{"order_id": "2", "customer_id": "7", "email": "ann@old.example", "total": "12"},
		{"order_id": "3", "customer_id": "9", "email": "bob@mail.example", "total": "50"},
		{"order_id": "4", "customer_id": "7", "email": "ann@old.example", "total": "8"},
	}
	fmt.Println("customer_id -> email violations:", violations(orders, []string{"customer_id"}, "email"))

	// Update anomaly: the app changes the email on the order it is looking at.
	orders[1]["email"] = "ann@new.example" // UPDATE ... WHERE order_id = 2
	fmt.Println("after updating one row:        ", violations(orders, []string{"customer_id"}, "email"))
	orders[1]["email"] = "ann@old.example"

	// Normalize: email depends on customer_id, not on the order. Split it out.
	customers := project(orders, []string{"customer_id", "email"})
	orderRows := project(orders, []string{"order_id", "customer_id", "total"})
	fmt.Printf("customers: %d rows, orders: %d rows, copies of ann's email: %d\\n",
		len(customers), len(orderRows), countEmail(customers, "ann@old.example"))

	// Now the change is one row, and a join gives every order the new email.
	for _, c := range customers {
		if c["customer_id"] == "7" {
			c["email"] = "ann@new.example"
		}
	}
	byID := map[string]Row{}
	for _, c := range customers {
		byID[c["customer_id"]] = c
	}
	for _, o := range orderRows {
		fmt.Printf("order %s -> %s\\n", o["order_id"], byID[o["customer_id"]]["email"])
	}
}

func countEmail(rows []Row, email string) int {
	n := 0
	for _, r := range rows {
		if r["email"] == email {
			n++
		}
	}
	return n
}`,
    expectedOutput: `customer_id -> email violations: []
after updating one row:         [7]
customers: 2 rows, orders: 4 rows, copies of ann's email: 1
order 1 -> ann@new.example
order 2 -> ann@new.example
order 3 -> bob@mail.example
order 4 -> ann@new.example`,
  },
  walkthrough: [
    { lines: [9, 18], text: "A `Row` maps column names to values, like a row read with `database/sql` into a map. `key` concatenates the values of some columns so they can be used as a map key." },
    { lines: [20, 38], text: "`violations` checks a functional dependency against data: remember the right-hand value seen for each left-hand value and flag any left-hand value seen with two different right-hand values. Data can only refute a dependency; the domain decides whether it should hold." },
    { lines: [40, 57], text: "`project` is `SELECT DISTINCT cols`: keep only the chosen columns and drop duplicate rows. Splitting a table means projecting it twice." },
    { lines: [59, 67], text: "The wide table repeats ann's email on three orders. The dependency `customer_id -> email` holds, so far." },
    { lines: [69, 72], text: "An application updates the email on the one order it was looking at. Now customer 7 has two emails: the update anomaly, detected as a violated dependency. (Restored afterwards for the next step.)" },
    { lines: [74, 78], text: "Normalize: `customers(customer_id, email)` and `orders(order_id, customer_id, total)`. Ann's email is now stored once." },
    { lines: [80, 93], text: "Changing the email is one row. Rebuilding the report is a join through `customer_id` (here a map lookup, which is what a hash join does), and every order shows the new email." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Pay the join cost of a normalized schema, then make it small. This is a **simulation** with a toy cost model.",
      "1. Run the guided steps up to `EXPLAIN ANALYZE SELECT u.name, o.amount FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 7`. **Expect:** a Nested Loop whose inner side is a Seq Scan over `orders`: finding one user's orders reads the whole orders table, because nothing indexes `orders.user_id`.\n2. Run the next step, `CREATE INDEX orders_user ON orders (user_id)`, and re-run the join. **Expect:** the inner side becomes an Index Scan on `orders_user`, and pages read drop from hundreds to a handful.\n3. Run `EXPLAIN ANALYZE SELECT o.id, u.name, o.amount FROM orders o JOIN users u ON o.user_id = u.id WHERE o.id < 6`. **Expect:** five index lookups into `users_pkey` (loops=5): fetching related rows by key is cheap.",
      "Takeaway: the usual cure for slow joins in a normalized schema is an index on the foreign key column (PostgreSQL does not create one automatically; InnoDB does), not duplicating the data. Denormalize when joins remain expensive after that, for example for wide aggregations, and then pick a sync mechanism.",
    ),
  },
  production: md(
    "- **Let the database enforce dependencies.** A `UNIQUE` constraint on `customers.email` and foreign keys from `orders` turn \"one email per customer\" from a hope into a rule. Application checks alone race under concurrency.\n- **Index foreign key columns** used in joins and in `ON DELETE` checks. PostgreSQL does not index the referencing column automatically; InnoDB requires an index on foreign key columns and creates one if needed.\n- **Inventory every denormalized copy**: what it copies, how it is kept in sync, how stale it may be, and how to rebuild it. A copy without a rebuild path eventually drifts.\n- **Reconcile.** Periodically compare denormalized values with the source (`SELECT post_id FROM posts p WHERE comment_count <> (SELECT count(*) FROM comments c WHERE c.post_id = p.id)`) and alert on drift.\n- **Watch hot rows.** Counters updated in every transaction serialise writers on one row; batch increments or keep per-shard counters if contention shows up in lock waits.\n- **Materialized views need a refresh schedule and monitoring**, and `REFRESH ... CONCURRENTLY` needs a unique index on the view.",
  ),
  mistakes: [
    {
      title: 'Storing a list in one column',
      wrong: `CREATE TABLE posts (id bigint PRIMARY KEY, tags text);  -- 'go,db,sql'
SELECT * FROM posts WHERE tags LIKE '%sql%';             -- also matches 'nosql'`,
      right: `CREATE TABLE post_tags (
  post_id bigint REFERENCES posts(id),
  tag     text,
  PRIMARY KEY (post_id, tag)
);
SELECT p.* FROM posts p JOIN post_tags t ON t.post_id = p.id WHERE t.tag = 'sql';`,
      explanation: "A comma-separated list breaks 1NF: you cannot index an element, constrain it, join on it, or remove one tag without string surgery, and substring matches give wrong answers. A junction table makes each tag a row. (A PostgreSQL `text[]` with a GIN index is a reasonable middle ground when tags have no attributes of their own.)",
    },
    {
      title: 'Updating a denormalized counter outside the transaction',
      wrong: `tx.ExecContext(ctx, "INSERT INTO comments (post_id, body) VALUES ($1, $2)", postID, body)
tx.Commit()
db.ExecContext(ctx, "UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1", postID)`,
      right: `tx.ExecContext(ctx, "INSERT INTO comments (post_id, body) VALUES ($1, $2)", postID, body)
tx.ExecContext(ctx, "UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1", postID)
tx.Commit()`,
      explanation: "If the process dies between the commit and the second statement, the counter is permanently off by one, and nothing will ever fix it. Keep both writes in one transaction (check every error), or derive the count asynchronously with a reconciliation job.",
    },
    {
      title: 'Normalizing away a historical fact',
      wrong: `-- order total computed from the CURRENT catalogue price
SELECT sum(l.quantity * p.price) FROM order_lines l JOIN products p USING (product_id) WHERE l.order_id = $1;`,
      right: `-- store what was charged at checkout
SELECT sum(l.quantity * l.unit_price) FROM order_lines l WHERE l.order_id = $1;`,
      explanation: "Last year's invoice changes every time a price changes. The price at checkout is a different fact from the current price, so storing it on the order line is correct modelling, not duplication.",
    },
    {
      title: 'Over-normalizing into entity-attribute-value tables',
      wrong: `CREATE TABLE attributes (entity_id bigint, name text, value text);`,
      explanation: "A generic `(entity, attribute, value)` table looks maximally flexible but loses types, `NOT NULL`, foreign keys and most indexing, and turns every read into a pivot. Model real columns for known attributes; for truly open-ended ones, a `jsonb` column is usually better than EAV.",
    },
  ],
  bestPractices: [
    "Start from functional dependencies: for each column ask which key it depends on, and put it in that key's table.",
    "Normalize the system of record to 3NF/BCNF by default and declare the dependencies as constraints (`PRIMARY KEY`, `UNIQUE`, foreign keys).",
    "Before denormalizing, index the join columns and measure; denormalize only the reads that are still too slow.",
    "For every denormalized copy, document the sync mechanism, the acceptable staleness and the rebuild procedure.",
    "Store historical facts (price paid, address shipped to) explicitly; they are not duplicates.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "`holds` tests a functional dependency against data. What does this print?",
      code: `package main

import "fmt"

type row struct{ student, course, teacher string }

// holds reports whether the FD a -> b holds in rows: equal a values never
// come with different b values.
func holds(rows []row, a, b func(row) string) bool {
	seen := map[string]string{}
	for _, r := range rows {
		if v, ok := seen[a(r)]; ok && v != b(r) {
			return false
		}
		seen[a(r)] = b(r)
	}
	return true
}

func main() {
	rows := []row{
		{"ana", "db", "kim"},
		{"ben", "db", "kim"},
		{"ana", "go", "lee"},
		{"cai", "go", "max"},
	}
	student := func(r row) string { return r.student }
	course := func(r row) string { return r.course }
	teacher := func(r row) string { return r.teacher }

	fmt.Println("course -> teacher:", holds(rows, course, teacher))
	fmt.Println("teacher -> course:", holds(rows, teacher, course))
	fmt.Println("student -> course:", holds(rows, student, course))
}`,
      answer: `course -> teacher: false
teacher -> course: true
student -> course: false`,
      explanation: "The course `go` is taught by both lee and max, so course does not determine teacher. Each teacher teaches one course here, so teacher -> course holds in this data (whether it holds in the domain is a business question). Ana takes two courses, so student does not determine course.",
    },
    {
      kind: 'mcq',
      prompt: "`order_lines(order_id, product_id, quantity, product_name)` has key `(order_id, product_id)` and `product_id -> product_name`. Which normal form does it violate first?",
      options: [
        "2NF: product_name depends on part of the composite key",
        "1NF: it has a composite key",
        "3NF only: product_name depends on a non-key column",
        "None: it is in BCNF",
      ],
      answer: 0,
      explanation: "A non-key column that depends on only part of a composite key is a partial dependency, which 2NF forbids. Move `product_name` to `products(product_id, product_name)`.",
    },
    {
      kind: 'mcq',
      prompt: "Which of these is **not** denormalization?",
      options: [
        "Storing the unit price paid on each order line",
        "Keeping `posts.comment_count` alongside the comments table",
        "Copying the customer's email onto every order row",
        "A materialized view joining orders and customers",
      ],
      answer: 0,
      explanation: "The price paid at checkout is a separate historical fact that must not change with the catalogue. The other three store a fact that can be derived from elsewhere, so they need a sync mechanism.",
    },
    {
      kind: 'mcq',
      prompt: "You split `orders(order_id, customer_id, city)` into `(order_id, city)` and `(customer_id, city)`. Several customers live in the same city. What happens when you join the parts back on `city`?",
      options: [
        "The join produces orders paired with customers they never belonged to (spurious rows): the split is lossy",
        "You get exactly the original rows",
        "You get fewer rows than the original",
        "The join fails because city is not unique",
      ],
      answer: 0,
      explanation: "A decomposition is lossless when the common columns are a key of one of the parts. `city` is a key of neither, so every order in a city is paired with every customer in that city.",
    },
  ],
  exercises: [
    {
      id: 'b3-nf-closure',
      title: 'Attribute closure: is it a key?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Closure(attrs, fds)`: every attribute determined by `attrs` under the functional dependencies `fds`, including `attrs` themselves, **sorted**.",
        "Algorithm: start with `attrs`; repeatedly apply any dependency whose `From` attributes are all in the set, adding its `To`; stop when a full pass adds nothing. A set of columns is a key of a table when its closure contains every column, which is how you check 2NF/3NF/BCNF mechanically.",
      ),
      starter: `package main

import "fmt"

// FD is a functional dependency: the values of From determine the value of To.
type FD struct {
	From []string
	To   string
}

// Closure returns every attribute determined by attrs under fds (including
// attrs themselves), sorted. Repeatedly apply any FD whose From attributes are
// all in the set, until nothing new is added.
func Closure(attrs []string, fds []FD) []string {
	// TODO: start from attrs, apply FDs until nothing changes, return sorted.
	return attrs
}

func main() {
	fds := []FD{
		{From: []string{"order_id"}, To: "customer_id"},
		{From: []string{"customer_id"}, To: "email"},
		{From: []string{"order_id", "product_id"}, To: "quantity"},
		{From: []string{"product_id"}, To: "price"},
	}
	fmt.Println(Closure([]string{"order_id"}, fds))
	fmt.Println(Closure([]string{"order_id", "product_id"}, fds))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// FD is a functional dependency: the values of From determine the value of To.
type FD struct {
	From []string
	To   string
}

// Closure returns every attribute determined by attrs under fds (including
// attrs themselves), sorted. Repeatedly apply any FD whose From attributes are
// all in the set, until nothing new is added.
func Closure(attrs []string, fds []FD) []string {
	in := map[string]bool{}
	for _, a := range attrs {
		in[a] = true
	}
	for changed := true; changed; {
		changed = false
		for _, fd := range fds {
			if in[fd.To] {
				continue
			}
			all := true
			for _, f := range fd.From {
				if !in[f] {
					all = false
					break
				}
			}
			if all {
				in[fd.To] = true
				changed = true
			}
		}
	}
	out := make([]string, 0, len(in))
	for a := range in {
		out = append(out, a)
	}
	slices.Sort(out)
	return out
}

func main() {
	fds := []FD{
		{From: []string{"order_id"}, To: "customer_id"},
		{From: []string{"customer_id"}, To: "email"},
		{From: []string{"order_id", "product_id"}, To: "quantity"},
		{From: []string{"product_id"}, To: "price"},
	}
	fmt.Println(Closure([]string{"order_id"}, fds))
	fmt.Println(Closure([]string{"order_id", "product_id"}, fds))
}`,
      hints: [
        "Keep the current set in a map[string]bool, seeded with attrs.",
        "Loop `for changed := true; changed; { changed = false; for each fd ... }` and set changed when you add an attribute.",
        "Collect the map keys into a slice and sort it with slices.Sort (import \"slices\"). Return an empty, non-nil slice or nil for no attributes: the tests accept both.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

var orderFDs = []FD{
	{From: []string{"order_id"}, To: "customer_id"},
	{From: []string{"customer_id"}, To: "email"},
	{From: []string{"order_id", "product_id"}, To: "quantity"},
	{From: []string{"product_id"}, To: "price"},
}

func TestClosure(t *testing.T) {
	cases := []struct {
		attrs []string
		want  []string
	}{
		{[]string{"order_id"}, []string{"customer_id", "email", "order_id"}},
		{[]string{"product_id"}, []string{"price", "product_id"}},
		{[]string{"order_id", "product_id"}, []string{"customer_id", "email", "order_id", "price", "product_id", "quantity"}},
		{[]string{"email"}, []string{"email"}},
		{nil, []string{}},
	}
	for _, c := range cases {
		got := Closure(c.attrs, orderFDs)
		if got == nil {
			got = []string{}
		}
		if !slices.Equal(got, c.want) {
			t.Errorf("Closure(%v) = %v, want %v", c.attrs, got, c.want)
		}
	}
}

func TestClosureChainsInAnyOrder(t *testing.T) {
	// The FDs are listed so that a single pass is not enough: d needs c, which needs b.
	fds := []FD{
		{From: []string{"c"}, To: "d"},
		{From: []string{"b"}, To: "c"},
		{From: []string{"a"}, To: "b"},
	}
	if got := Closure([]string{"a"}, fds); !slices.Equal(got, []string{"a", "b", "c", "d"}) {
		t.Errorf("Closure([a]) = %v, want [a b c d]: keep applying FDs until nothing changes", got)
	}
}

func TestIsKey(t *testing.T) {
	all := []string{"customer_id", "email", "order_id", "price", "product_id", "quantity"}
	if !slices.Equal(Closure([]string{"order_id", "product_id"}, orderFDs), all) {
		t.Errorf("(order_id, product_id) should determine every attribute of order_lines")
	}
	if slices.Equal(Closure([]string{"order_id"}, orderFDs), all) {
		t.Errorf("order_id alone must not be a key of order_lines")
	}
}` },
      expectedOutputDescription: "`TestClosure`, `TestClosureChainsInAnyOrder` and `TestIsKey` pass.",
    },
    {
      id: 'b3-nf-lossless',
      title: 'Lossless or lossy split?',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Lossless(rows, a, b)`: project `rows` onto columns `a` and onto columns `b` (distinct rows, like `SELECT DISTINCT`), natural-join the two projections on their common columns, and report whether the result is **exactly** the original set of rows.",
        "Compare **sets**: duplicate input rows do not matter. Use the provided `canon` to turn a row into a comparable string. With no common columns the join is a cross product.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Row is one row: column name -> value.
type Row map[string]string

// canon renders a row as "col=val,..." with columns sorted, so rows can be compared.
func canon(r Row) string {
	cols := make([]string, 0, len(r))
	for c := range r {
		cols = append(cols, c)
	}
	slices.Sort(cols)
	var b strings.Builder
	for i, c := range cols {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(c + "=" + r[c])
	}
	return b.String()
}

// Lossless reports whether splitting rows into the projections on a and on b
// (SELECT DISTINCT a ..., SELECT DISTINCT b ...) and joining them back on their
// common columns gives exactly the original set of rows. A lossy split creates
// rows that never existed (spurious tuples).
func Lossless(rows []Row, a, b []string) bool {
	// TODO: project rows onto a and onto b (distinct), join the two projections
	// on their common columns, and compare the result with the original rows as sets.
	return true
}

func main() {
	rows := []Row{
		{"order_id": "1", "customer_id": "7", "city": "Oslo"},
		{"order_id": "2", "customer_id": "7", "city": "Oslo"},
		{"order_id": "3", "customer_id": "9", "city": "Oslo"},
	}
	fmt.Println(Lossless(rows, []string{"order_id", "customer_id"}, []string{"customer_id", "city"}))
	fmt.Println(Lossless(rows, []string{"order_id", "city"}, []string{"customer_id", "city"}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Row is one row: column name -> value.
type Row map[string]string

// canon renders a row as "col=val,..." with columns sorted, so rows can be compared.
func canon(r Row) string {
	cols := make([]string, 0, len(r))
	for c := range r {
		cols = append(cols, c)
	}
	slices.Sort(cols)
	var b strings.Builder
	for i, c := range cols {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(c + "=" + r[c])
	}
	return b.String()
}

// Lossless reports whether splitting rows into the projections on a and on b
// (SELECT DISTINCT a ..., SELECT DISTINCT b ...) and joining them back on their
// common columns gives exactly the original set of rows. A lossy split creates
// rows that never existed (spurious tuples).
func Lossless(rows []Row, a, b []string) bool {
	proj := func(cols []string) []Row {
		seen := map[string]bool{}
		var out []Row
		for _, r := range rows {
			p := Row{}
			for _, c := range cols {
				p[c] = r[c]
			}
			if k := canon(p); !seen[k] {
				seen[k] = true
				out = append(out, p)
			}
		}
		return out
	}
	var common []string
	for _, c := range a {
		if slices.Contains(b, c) {
			common = append(common, c)
		}
	}
	joined := map[string]bool{}
	for _, x := range proj(a) {
		for _, y := range proj(b) {
			match := true
			for _, c := range common {
				if x[c] != y[c] {
					match = false
					break
				}
			}
			if !match {
				continue
			}
			r := Row{}
			for c, v := range x {
				r[c] = v
			}
			for c, v := range y {
				r[c] = v
			}
			joined[canon(r)] = true
		}
	}
	orig := map[string]bool{}
	for _, r := range rows {
		orig[canon(r)] = true
	}
	if len(joined) != len(orig) {
		return false
	}
	for k := range orig {
		if !joined[k] {
			return false
		}
	}
	return true
}

func main() {
	rows := []Row{
		{"order_id": "1", "customer_id": "7", "city": "Oslo"},
		{"order_id": "2", "customer_id": "7", "city": "Oslo"},
		{"order_id": "3", "customer_id": "9", "city": "Oslo"},
	}
	fmt.Println(Lossless(rows, []string{"order_id", "customer_id"}, []string{"customer_id", "city"}))
	fmt.Println(Lossless(rows, []string{"order_id", "city"}, []string{"customer_id", "city"}))
}`,
      hints: [
        "Write a small proj(cols) helper that builds Row values with only those columns and skips any whose canon string was seen.",
        "Common columns: those in a that are also in b (slices.Contains). Two projected rows join when they agree on every common column; the joined row is the union of their columns.",
        "Put canon(joined row) in one set and canon(original row) in another; lossless means the two sets are equal (same size, every original present).",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func orders() []Row {
	return []Row{
		{"order_id": "1", "customer_id": "7", "email": "ann@a.test", "city": "Oslo"},
		{"order_id": "2", "customer_id": "7", "email": "ann@a.test", "city": "Oslo"},
		{"order_id": "3", "customer_id": "9", "email": "bob@b.test", "city": "Oslo"},
		{"order_id": "4", "customer_id": "5", "email": "cy@c.test", "city": "Lima"},
	}
}

func TestLosslessOnTheDeterminant(t *testing.T) {
	// customer_id -> email, city holds, and customer_id is the common column.
	if !Lossless(orders(), []string{"order_id", "customer_id"}, []string{"customer_id", "email", "city"}) {
		t.Errorf("splitting on customer_id (which determines email and city) must be lossless")
	}
}

func TestLossyOnANonKey(t *testing.T) {
	// city is shared by customers 7 and 9: joining on city invents rows.
	if Lossless(orders(), []string{"order_id", "city"}, []string{"customer_id", "email", "city"}) {
		t.Errorf("joining back on city pairs order 1 with customer 9: that split is lossy")
	}
}

func TestNoCommonColumns(t *testing.T) {
	// No shared column: the join is a cross product, which only reproduces the
	// table if it really was one.
	if Lossless(orders(), []string{"order_id"}, []string{"customer_id", "email", "city"}) {
		t.Errorf("a split with no common column is a cross join: lossy here")
	}
	single := []Row{{"x": "1", "y": "2"}}
	if !Lossless(single, []string{"x"}, []string{"y"}) {
		t.Errorf("a one-row table is trivially reproduced by any split")
	}
}

func TestDuplicatesAreSets(t *testing.T) {
	rows := append(orders(), orders()[0]) // a duplicate row
	if !Lossless(rows, []string{"order_id", "customer_id"}, []string{"customer_id", "email", "city"}) {
		t.Errorf("compare sets of rows: a duplicate in the input must not make the split lossy")
	}
}` },
      expectedOutputDescription: "All four tests pass: lossless on a determinant, lossy on a shared non-key, cross joins, set semantics.",
    },
  ],
  realWorld: md(
    "- **E. F. Codd** introduced the relational model and normalization in 1970-71; William Kent's [A Simple Guide to Five Normal Forms in Relational Database Theory](https://www.bkent.net/Doc/simple5.htm) (1983) is still the clearest short explanation, and [Wikipedia's normalization article](https://en.wikipedia.org/wiki/Database_normalization) walks through the forms with examples.\n- **PostgreSQL** gives you the enforcement and the sanctioned shortcuts: [constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) (including foreign keys and `UNIQUE`), [generated columns](https://www.postgresql.org/docs/current/ddl-generated-columns.html) and [materialized views](https://www.postgresql.org/docs/current/rules-materializedviews.html). MySQL documents [generated columns](https://dev.mysql.com/doc/refman/8.4/en/create-table-generated-columns.html) and has no materialized views.\n- **Common industry pattern**: a normalized OLTP database as the system of record, with search indexes, caches and analytics warehouses as denormalized, rebuildable projections fed by change data capture. The [B-tree indexes lesson](/lesson/b3-db-indexes-btree) showed the search-index half of this picture.",
  ),
  goConnection: {
    lessons: ['l5-sql-schema', 'l5-sql-queries', 'l5-transactions', 'l5-repository', 'l2-maps'],
    note: md(
      "The schema lives in migrations (`l5-sql-schema`), and joins come back as rows you scan into structs (`l5-sql-queries`). In Go the normalized shape often reappears as nested structs: an `Order` with a `Customer` field populated by a join, not a copy stored in the orders table.",
      "When you denormalize, the Go code is where copies go wrong: keep every write to the copy inside the same `*sql.Tx` as the source write (`l5-transactions`) and hide it behind one repository method (`l5-repository`) so no caller can update one without the other. The map-based `key`/`project` helpers in the example are the same tools a hash join uses (`l2-maps`).",
    ),
  },
  summary: [
    "Anomalies (update, insert, delete) come from storing a fact somewhere other than with the key it depends on.",
    "Functional dependencies drive normalization: 1NF atomic values, 2NF no partial dependencies, 3NF no transitive ones, BCNF every determinant a key.",
    "A decomposition is lossless when the shared columns are a key of one part; otherwise joins invent rows.",
    "Historical facts such as the price paid are not duplicates; store them explicitly.",
    "Denormalize deliberately, with a named sync mechanism, a known staleness and a rebuild path; index foreign keys before reaching for it.",
  ],
  furtherReading: [
    { title: 'A Simple Guide to Five Normal Forms (William Kent)', url: 'https://www.bkent.net/Doc/simple5.htm', kind: 'tutorial' },
    { title: 'Database normalization (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Database_normalization', kind: 'tutorial' },
    { title: 'PostgreSQL: Constraints', url: 'https://www.postgresql.org/docs/current/ddl-constraints.html', kind: 'official' },
    { title: 'PostgreSQL: Generated columns', url: 'https://www.postgresql.org/docs/current/ddl-generated-columns.html', kind: 'official' },
    { title: 'PostgreSQL: Materialized views', url: 'https://www.postgresql.org/docs/current/rules-materializedviews.html', kind: 'official' },
  ],
  thinking: {
    model: 'Every fact should live in one place, next to the key it depends on. Anomalies are what happens when a fact is copied: one copy changes and the others become lies. Denormalizing means accepting a copy on purpose and naming who keeps it true.',
    questions: [
      'What does each column depend on: the whole key, part of it, or another non-key column?',
      'If this value changes, how many rows must change with it?',
      'Is this repeated value a copy of a current fact, or a historical fact recorded at a moment (like the price paid)?',
      'If I denormalize, what mechanism keeps the copy in sync, how stale can it be, and how do I rebuild it?',
      'Is the slow query really a join problem, or a missing index?',
    ],
    approach: [
      'List the functional dependencies in plain words, such as "product id determines product name".',
      'Split tables so every determinant is a key, and check that the shared columns are a key of one side so joins stay lossless.',
      'Keep historical facts as their own columns on purpose.',
      'Measure the read path; denormalize only a proven hot spot, and write down the sync mechanism and the rebuild path next to it.',
    ],
    rulesOfThumb: [
      'Normalize to 3NF by default; it removes most anomalies with little effort.',
      'Before denormalizing a join, index its foreign keys and look at the plan.',
      'A denormalized counter must be updated in the same transaction as the rows it counts, or derived later from them.',
      'Entity-attribute-value tables give up types, constraints and query plans; use JSON columns or real tables instead.',
    ],
    misconceptions: [
      { myth: 'Copying the price onto an order line is denormalization.', reality: 'The price at the time of purchase is a different fact from the current price; storing it is correct modelling.' },
    ],
    models: ['invariants-first', 'data-outlives-code', 'name-the-tradeoff'],
  },
}
