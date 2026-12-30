import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5b.ts'

export const lesson: Lesson = {
  id: 'l5-repository',
  moduleId: 'l5-m20-repository-pattern',
  title: 'The repository pattern in Go',
  minutes: 16,
  objectives: [
    'Hide storage behind a small interface declared by the code that uses it',
    'Translate driver errors into domain errors such as ErrNotFound and ErrConflict',
    'Write a PostgreSQL repository and an in-memory fake that satisfy the same interface',
    'Test services and handlers against fakes, and repositories against a real database',
    'Run several repositories in one transaction',
  ],
  skills: ['backend', 'databases', 'testing', 'interfaces'],
  intro: md(
    "A **repository** is a type that loads and saves domain objects, hiding how. The service layer asks `users.ByID(ctx, 42)` and gets a `User` or `ErrNotFound`; it doesn't know whether that took SQL, a cache or a map. The handler above it knows even less.",
    "Go's implicit interfaces make the pattern lightweight. The **consumer** (your service) declares the interface with only the methods it calls. The PostgreSQL implementation is a plain struct with a `*sql.DB`; it never mentions the interface. An in-memory fake satisfies the same interface, so services and handlers can be tested in microseconds, without a database.",
    "The pattern is also where storage details stop. `sql.ErrNoRows`, SQLSTATE `23505` and `*pgconn.PgError` are translated into **domain errors** inside the repository, so nothing above it imports `database/sql`.",
  ),
  analogy: md(
    "A repository is a library's front desk. You ask for \"the book with this catalogue number\" and get the book or \"we don't have it\". Whether it came from the open shelves, the basement stacks or another branch is the desk's business. A fake repository is a desk staffed for a training day with a box of books under the counter: same questions, same kinds of answers, no building required.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'POST /users'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Follow a request through middleware, the mux and the handler into the database step. In a layered service that DB step lives behind a repository interface: the handler calls the service, the service calls `users.ByID`, and only the repository runs SQL. Swap the repository for an in-memory fake and everything left of the DB box is unchanged, which is what makes it testable.",
    ),
  },
  internals: md(
    "### The PostgreSQL implementation",
    fence(`type PostgresUsers struct {
	db *sql.DB
}

func NewPostgresUsers(db *sql.DB) *PostgresUsers { return &PostgresUsers{db: db} }

func (p *PostgresUsers) Create(ctx context.Context, u *User) error {
	err := p.db.QueryRowContext(ctx,
		\`INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id\`,
		u.Email, u.Name).Scan(&u.ID)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrConflict
	}
	return err
}

func (p *PostgresUsers) ByID(ctx context.Context, id int64) (User, error) {
	var u User
	err := p.db.QueryRowContext(ctx,
		\`SELECT id, email, name FROM users WHERE id = $1\`, id).Scan(&u.ID, &u.Email, &u.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return u, err
}`),
    "It returns a concrete `*PostgresUsers` (\"accept interfaces, return structs\"), and `main` wires it in: `svc := &Service{users: NewPostgresUsers(db)}`. Implicit satisfaction means the storage package never imports the service package, so there is no import cycle and no central `interfaces.go`.",
    "### Designing the interface",
    "- **Small and use-case shaped**: `ByEmail` and `Create` for the sign-up service, not a generic `Find(filter map[string]any)`. Different consumers may declare different, overlapping interfaces over the same struct.\n- **Domain types in, domain types out**: `User`, not `*sql.Rows` or `sql.Null[string]`.\n- **context.Context first** on every method, so cancellations reach the database.\n- **Domain errors**: `ErrNotFound`, `ErrConflict`, defined in the domain (or service) package and checked with `errors.Is`.",
    "### What the fake must honor",
    "A fake is only useful if it behaves like the real thing where it matters: the same errors for the same situations (duplicate email → `ErrConflict`), IDs assigned on create, safety for concurrent use (`sync.Mutex`), and **no aliasing**: return copies, because a database never hands you a pointer into its storage.",
  ),
  deepDive: md(
    "### Transactions across repositories",
    "Repositories that each hold a `*sql.DB` can't share a transaction. A common solution is a small interface satisfied by both `*sql.DB` and `*sql.Tx`, plus a store that builds transaction-bound repositories:",
    fence(`type DBTX interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type Repos struct {
	Users  *PostgresUsers // built on a DBTX instead of *sql.DB
	Orders *PostgresOrders
}

func (s *Store) WithTx(ctx context.Context, fn func(Repos) error) error {
	return withTx(ctx, s.db, func(tx *sql.Tx) error {
		return fn(Repos{Users: &PostgresUsers{db: tx}, Orders: &PostgresOrders{db: tx}})
	})
}`),
    "The service decides the transaction boundary (`store.WithTx`) without seeing SQL. The fake version of `WithTx` can simply call `fn` with the in-memory repositories.",
    "### Testing strategy",
    "- **Services and handlers**: in-memory fakes; fast, deterministic, no Docker.\n- **Repositories**: integration tests against real PostgreSQL (lesson `l5-drivers`), because the SQL itself is what you're testing.\n- **Contract tests**: one test function, `testUserStore(t, newStore func() UserStore)`, run against both the fake and the PostgreSQL implementation, keeps the fake honest.",
    "### When not to bother",
    "A small service with a handful of queries may be clearer calling `*sql.DB` (or code generated by sqlc) directly from its service functions. Introduce the interface when you need a second implementation: a fake for tests, a cache decorator, or a different store. Avoid generic repositories (`Repository[T]` with `FindAll`, `Save`) that hide the queries your database needs to be fast.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
)

// Domain errors: storage implementations translate their own errors into these.
var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("already exists")
)

type User struct {
	ID    int64  \`json:"id"\`
	Email string \`json:"email"\`
	Name  string \`json:"name"\`
}

// UserStore is declared by the code that uses it, with only what it needs.
// A PostgreSQL implementation and the in-memory fake below both satisfy it.
type UserStore interface {
	Create(ctx context.Context, u *User) error // sets u.ID
	ByID(ctx context.Context, id int64) (User, error)
}

type Service struct {
	users UserStore
}

func (s *Service) Register(ctx context.Context, email, name string) (User, error) {
	u := User{Email: strings.ToLower(strings.TrimSpace(email)), Name: name}
	if err := s.users.Create(ctx, &u); err != nil {
		return User{}, fmt.Errorf("register %s: %w", u.Email, err)
	}
	return u, nil
}

func (s *Service) handleGetUser(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	u, err := s.users.ByID(r.Context(), id)
	switch {
	case errors.Is(err, ErrNotFound):
		http.Error(w, "not found", http.StatusNotFound)
	case err != nil:
		http.Error(w, "internal error", http.StatusInternalServerError)
	default:
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(u)
	}
}

// memUsers is an in-memory UserStore for tests and local development.
type memUsers struct {
	mu     sync.Mutex
	lastID int64
	byID   map[int64]User
}

func newMemUsers() *memUsers { return &memUsers{byID: map[int64]User{}} }

func (m *memUsers) Create(_ context.Context, u *User) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, existing := range m.byID {
		if existing.Email == u.Email {
			return ErrConflict // what the unique index does in PostgreSQL
		}
	}
	m.lastID++
	u.ID = m.lastID
	m.byID[u.ID] = *u
	return nil
}

func (m *memUsers) ByID(_ context.Context, id int64) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.byID[id]
	if !ok {
		return User{}, ErrNotFound
	}
	return u, nil
}

func main() {
	svc := &Service{users: newMemUsers()}
	ctx := context.Background()

	fmt.Println(svc.Register(ctx, "Ada@Example.com", "Ada"))
	_, err := svc.Register(ctx, "ada@example.com ", "Imposter")
	fmt.Println(err, "| conflict:", errors.Is(err, ErrConflict))

	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", svc.handleGetUser)
	for _, path := range []string{"/users/1", "/users/42", "/users/abc"} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		fmt.Printf("GET %-10s %d %s", path, w.Code, w.Body)
	}
}`,
    expectedOutput: `{1 ada@example.com Ada} <nil>
register ada@example.com: already exists | conflict: true
GET /users/1   200 {"id":1,"email":"ada@example.com","name":"Ada"}
GET /users/42  404 not found
GET /users/abc 400 bad id`,
  },
  walkthrough: [
    { lines: [15, 25], text: "Domain errors and the domain type. Every storage implementation must speak in these terms; JSON tags belong to the API representation of `User`." },
    { lines: [27, 32], text: "The interface lives with its consumer and lists only the two methods the service uses. Neither implementation mentions it." },
    { lines: [34, 44], text: "The service normalizes the email and delegates storage. It wraps errors with `%w`, so callers can still test `errors.Is(err, ErrConflict)`." },
    { lines: [46, 62], text: "The handler maps domain errors to HTTP statuses: `ErrNotFound` → 404, anything unexpected → 500. It never sees `sql.ErrNoRows`." },
    { lines: [64, 85], text: "The fake: a mutex for concurrent requests, sequential IDs, and the same `ErrConflict` that a unique index violation produces in the PostgreSQL implementation. It stores a copy of the `User` value, not the caller's pointer." },
    { lines: [87, 95], text: "`ByID` returns `ErrNotFound` for a missing id, exactly as `PostgresUsers.ByID` does after translating `sql.ErrNoRows`." },
    { lines: [97, 112], text: "Wiring: in `main` of a real service this would be `NewPostgresUsers(db)`. The second registration differs only in case and whitespace, so normalization plus the store's uniqueness check reports a conflict. The handler is exercised with `httptest`, no network or database needed." },
  ],
  mistakes: [
    {
      title: 'Leaking database/sql errors and types upward',
      wrong: `func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	u, err := h.users.ByID(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) { // handler now depends on database/sql
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	// ...
}`,
      right: `// in the repository:
if errors.Is(err, sql.ErrNoRows) {
	return User{}, ErrNotFound
}

// in the handler:
if errors.Is(err, ErrNotFound) {
	http.Error(w, "not found", http.StatusNotFound)
	return
}`,
      explanation: "If handlers check `sql.ErrNoRows`, every fake must mimic `database/sql`, and adding a cache in front of the store, or switching to a store that isn't SQL, means auditing every handler. Translate once, at the boundary.",
    },
    {
      title: 'Declaring a huge interface next to the implementation',
      wrong: `// package postgres
type UserRepository interface {
	Create(...) error
	ByID(...) (User, error)
	ByEmail(...) (User, error)
	List(...) ([]User, error)
	Update(...) error
	Delete(...) error
	CountByCountry(...) (map[string]int, error)
	// ... 15 more
}`,
      right: `// package signup (the consumer)
type userStore interface {
	ByEmail(ctx context.Context, email string) (User, error)
	Create(ctx context.Context, u *User) error
}`,
      explanation: "A producer-side mega-interface forces every fake to implement twenty methods and couples all consumers to all of them. Let each consumer declare the few methods it needs; the concrete PostgreSQL type satisfies them all implicitly.",
    },
    {
      title: 'A fake that shares memory with callers',
      wrong: `func (m *memPosts) Get(_ context.Context, id int64) (*Post, error) {
	return m.posts[id], nil // pointer into the store's map
}`,
      right: `func (m *memPosts) Get(_ context.Context, id int64) (Post, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, ok := m.posts[id]
	if !ok {
		return Post{}, ErrNotFound
	}
	p.Tags = slices.Clone(p.Tags)
	return p, nil
}`,
      explanation: "If the fake returns pointers or shared slices, code that modifies a result \"saves\" it without calling `Update`. Tests pass against the fake and the bug appears only with PostgreSQL. Return copies (including slices and maps inside), lock for concurrent use, and return `ErrNotFound` like the real store.",
    },
    {
      title: 'Opening transactions inside individual repository methods',
      wrong: `func (r *Orders) Create(ctx context.Context, o *Order) error {
	tx, _ := r.db.BeginTx(ctx, nil) // its own transaction
	// ...
}
// service: orders.Create(...) then stock.Reserve(...): not atomic together`,
      right: `err := store.WithTx(ctx, func(r Repos) error {
	if err := r.Orders.Create(ctx, o); err != nil {
		return err
	}
	return r.Stock.Reserve(ctx, o.SKU, o.Qty)
})`,
      explanation: "The unit of atomicity is the business operation, which usually spans repositories. Let the service own the boundary and give repositories a `DBTX` that may be a transaction.",
    },
  ],
  bestPractices: [
    "Declare small repository interfaces in the consuming package; return concrete types from constructors.",
    "Use domain types and `context.Context` in every method signature; no `*sql.Rows` or `sql.Null` in the interface.",
    "Translate `sql.ErrNoRows` and constraint violations into domain errors inside the repository.",
    "Make fakes faithful: same errors, mutex-protected, copies out, and run one contract test suite against fake and real store.",
    "Let the service own transactions spanning several repositories via a `DBTX` interface or a `WithTx` helper.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Where should the `UserStore` interface used by the sign-up service be declared?',
      options: [
        'In the postgres package, next to PostgresUsers',
        'In the sign-up (consumer) package, with only the methods sign-up calls',
        'In a shared interfaces package imported by everything',
        'Nowhere; Go repositories don\'t use interfaces',
      ],
      answer: 1,
      explanation: "Implicit interfaces let the consumer define exactly what it needs. The concrete type satisfies it without importing the consumer, avoiding cycles and bloated fakes.",
    },
    {
      kind: 'findbug',
      prompt: 'Tests with the in-memory fake pass, but in production a handler\'s changes to a post are not saved, while in tests they are. Click the line in the fake that hides the bug.',
      code: `type memPosts struct {
	mu    sync.Mutex
	posts map[int64]*Post
}

func (m *memPosts) Get(_ context.Context, id int64) (*Post, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, ok := m.posts[id]
	if !ok {
		return nil, ErrNotFound
	}
	return p, nil
}`,
      bugLines: [13],
      explanation: "The fake returns the pointer stored in its map, so a handler that edits the result without calling `Update` changes the fake's data and the test passes. The PostgreSQL store returns a fresh copy, so the edit is lost. Return a copy: `cp := *p; return &cp, nil` (cloning slices too), or return `Post` by value.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pair of tests gives the best confidence for a repository-based service?',
      options: [
        'Only end-to-end tests through the UI',
        'Service tests against a fake, plus repository integration tests against real PostgreSQL',
        'Repository tests against SQLite, because they are fast',
        'Only service tests with a mocking library that checks every call',
      ],
      answer: 1,
      explanation: "Fakes make service logic fast to test; the SQL itself must be tested against the real database engine. A shared contract test keeps the fake aligned with the real implementation.",
    },
  ],
  exercises: [
    {
      id: 'l5-repository-ex1',
      title: 'A faithful in-memory PostStore',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `MemPosts`, an in-memory `PostStore` good enough to trust in service tests:",
        "- `Create` assigns IDs 1, 2, 3, ... and stores the post.\n- `Get` returns the post or `ErrNotFound`; `Update` replaces an existing post or returns `ErrNotFound` (it must not create one).\n- `ListByAuthor` returns that author's posts ordered by ID.\n- It must be safe for concurrent use, and it must **never share** a `Tags` slice with callers, in either direction, just as a database hands out fresh copies.",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

var ErrNotFound = errors.New("not found")

type Post struct {
	ID       int64
	AuthorID int64
	Title    string
	Tags     []string
}

// PostStore is what the blog service needs from storage.
type PostStore interface {
	Create(ctx context.Context, p *Post) error // assigns p.ID (1, 2, 3, ...)
	Get(ctx context.Context, id int64) (Post, error)
	Update(ctx context.Context, p Post) error
	ListByAuthor(ctx context.Context, authorID int64) ([]Post, error) // ordered by ID
}

// MemPosts is an in-memory PostStore. It is safe for concurrent use and never
// shares slices with its callers, just as a database returns fresh copies.
type MemPosts struct {
	mu     sync.Mutex
	lastID int64
	posts  map[int64]Post
}

var _ PostStore = (*MemPosts)(nil)

func NewMemPosts() *MemPosts { return &MemPosts{posts: map[int64]Post{}} }

func (m *MemPosts) Create(_ context.Context, p *Post) error {
	// TODO: assign the next ID and store a copy.
	return nil
}

func (m *MemPosts) Get(_ context.Context, id int64) (Post, error) {
	// TODO: return a copy, or ErrNotFound.
	return Post{}, nil
}

func (m *MemPosts) Update(_ context.Context, p Post) error {
	// TODO: replace an existing post, or return ErrNotFound.
	return nil
}

func (m *MemPosts) ListByAuthor(_ context.Context, authorID int64) ([]Post, error) {
	// TODO: the author's posts ordered by ID.
	return nil, nil
}

func main() {
	ctx := context.Background()
	s := NewMemPosts()
	p := Post{AuthorID: 7, Title: "Hello", Tags: []string{"go"}}
	s.Create(ctx, &p)
	p.Tags[0] = "changed by caller"
	got, err := s.Get(ctx, p.ID)
	fmt.Println(got, err)
	_, err = s.Get(ctx, 99)
	fmt.Println(err)
}`,
      solution: `package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
)

var ErrNotFound = errors.New("not found")

type Post struct {
	ID       int64
	AuthorID int64
	Title    string
	Tags     []string
}

// PostStore is what the blog service needs from storage.
type PostStore interface {
	Create(ctx context.Context, p *Post) error // assigns p.ID (1, 2, 3, ...)
	Get(ctx context.Context, id int64) (Post, error)
	Update(ctx context.Context, p Post) error
	ListByAuthor(ctx context.Context, authorID int64) ([]Post, error) // ordered by ID
}

// MemPosts is an in-memory PostStore. It is safe for concurrent use and never
// shares slices with its callers, just as a database returns fresh copies.
type MemPosts struct {
	mu     sync.Mutex
	lastID int64
	posts  map[int64]Post
}

var _ PostStore = (*MemPosts)(nil)

func NewMemPosts() *MemPosts { return &MemPosts{posts: map[int64]Post{}} }

func clonePost(p Post) Post {
	p.Tags = slices.Clone(p.Tags)
	return p
}

func (m *MemPosts) Create(_ context.Context, p *Post) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.lastID++
	p.ID = m.lastID
	m.posts[p.ID] = clonePost(*p)
	return nil
}

func (m *MemPosts) Get(_ context.Context, id int64) (Post, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, ok := m.posts[id]
	if !ok {
		return Post{}, ErrNotFound
	}
	return clonePost(p), nil
}

func (m *MemPosts) Update(_ context.Context, p Post) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.posts[p.ID]; !ok {
		return ErrNotFound
	}
	m.posts[p.ID] = clonePost(p)
	return nil
}

func (m *MemPosts) ListByAuthor(_ context.Context, authorID int64) ([]Post, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []Post
	for _, p := range m.posts {
		if p.AuthorID == authorID {
			out = append(out, clonePost(p))
		}
	}
	slices.SortFunc(out, func(a, b Post) int { return cmp.Compare(a.ID, b.ID) })
	return out, nil
}

func main() {
	ctx := context.Background()
	s := NewMemPosts()
	p := Post{AuthorID: 7, Title: "Hello", Tags: []string{"go"}}
	s.Create(ctx, &p)
	p.Tags[0] = "changed by caller"
	got, err := s.Get(ctx, p.ID)
	fmt.Println(got, err)
	_, err = s.Get(ctx, 99)
	fmt.Println(err)
}`,
      hints: [
        "Lock `m.mu` at the start of every method and `defer m.mu.Unlock()`.",
        "A helper `clonePost(p Post) Post` that sets `p.Tags = slices.Clone(p.Tags)` handles copying; use it when storing **and** when returning.",
        "Map iteration order is random: collect the author's posts, then `slices.SortFunc` by ID with `cmp.Compare` (add the `cmp` and `slices` imports).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"reflect"
	"sync"
	"testing"
)

var ctx = context.Background()

func TestCreateGetUpdate(t *testing.T) {
	s := NewMemPosts()
	a := Post{AuthorID: 1, Title: "first", Tags: []string{"go"}}
	b := Post{AuthorID: 1, Title: "second"}
	if err := s.Create(ctx, &a); err != nil || a.ID != 1 {
		t.Fatalf("Create a: id=%d err=%v, want id 1", a.ID, err)
	}
	if err := s.Create(ctx, &b); err != nil || b.ID != 2 {
		t.Fatalf("Create b: id=%d err=%v, want id 2", b.ID, err)
	}
	got, err := s.Get(ctx, 1)
	if err != nil || !reflect.DeepEqual(got, a) {
		t.Fatalf("Get(1) = %+v, %v; want %+v", got, err, a)
	}
	if _, err := s.Get(ctx, 3); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Get(3) err = %v, want ErrNotFound", err)
	}
	b.Title = "second, edited"
	if err := s.Update(ctx, b); err != nil {
		t.Fatalf("Update: %v", err)
	}
	if got, _ := s.Get(ctx, 2); got.Title != "second, edited" {
		t.Fatalf("after Update, title = %q", got.Title)
	}
	if err := s.Update(ctx, Post{ID: 42, Title: "ghost"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Update(42) err = %v, want ErrNotFound", err)
	}
	if _, err := s.Get(ctx, 42); !errors.Is(err, ErrNotFound) {
		t.Fatal("Update of a missing post must not create it")
	}
}

func TestNoSharedSlices(t *testing.T) {
	s := NewMemPosts()
	p := Post{AuthorID: 1, Title: "t", Tags: []string{"go", "sql"}}
	s.Create(ctx, &p)
	p.Tags[0] = "MUTATED-AFTER-CREATE"
	got, _ := s.Get(ctx, p.ID)
	if got.Tags[0] != "go" {
		t.Fatalf("store shares the Tags slice passed to Create: %v", got.Tags)
	}
	got.Tags[1] = "MUTATED-AFTER-GET"
	again, _ := s.Get(ctx, p.ID)
	if again.Tags[1] != "sql" {
		t.Fatalf("store shares the Tags slice returned by Get: %v", again.Tags)
	}
	list, _ := s.ListByAuthor(ctx, 1)
	list[0].Tags[0] = "MUTATED-AFTER-LIST"
	again, _ = s.Get(ctx, p.ID)
	if again.Tags[0] != "go" {
		t.Fatalf("store shares the Tags slice returned by ListByAuthor: %v", again.Tags)
	}
	upd := Post{ID: p.ID, AuthorID: 1, Title: "t", Tags: []string{"x"}}
	s.Update(ctx, upd)
	upd.Tags[0] = "MUTATED-AFTER-UPDATE"
	again, _ = s.Get(ctx, p.ID)
	if again.Tags[0] != "x" {
		t.Fatalf("store shares the Tags slice passed to Update: %v", again.Tags)
	}
}

func TestListByAuthorOrdered(t *testing.T) {
	s := NewMemPosts()
	for i := 0; i < 20; i++ {
		p := Post{AuthorID: int64(i%2 + 1), Title: "p"}
		s.Create(ctx, &p)
	}
	list, err := s.ListByAuthor(ctx, 2)
	if err != nil || len(list) != 10 {
		t.Fatalf("ListByAuthor(2): %d posts, err %v; want 10", len(list), err)
	}
	for i, p := range list {
		if p.AuthorID != 2 || p.ID != int64(2*i+2) {
			t.Fatalf("list[%d] = %+v; want author 2, id %d (ordered by ID)", i, p, 2*i+2)
		}
	}
	if list, _ := s.ListByAuthor(ctx, 99); len(list) != 0 {
		t.Fatalf("unknown author: %d posts", len(list))
	}
}

func TestConcurrentCreate(t *testing.T) {
	s := NewMemPosts()
	var wg sync.WaitGroup
	ids := make([]int64, 50)
	for i := range ids {
		wg.Go(func() {
			p := Post{AuthorID: 1, Title: "c"}
			s.Create(ctx, &p)
			ids[i] = p.ID
		})
	}
	wg.Wait()
	seen := map[int64]bool{}
	for _, id := range ids {
		if id < 1 || id > 50 || seen[id] {
			t.Fatalf("IDs are not unique 1..50: %v", ids)
		}
		seen[id] = true
	}
}` },
      expectedOutputDescription: 'All four tests pass: CRUD, no shared slices, ordering, and concurrent creates.',
    },
  ],
  summary: [
    'A repository hides storage behind a small interface declared by its consumer; implementations satisfy it implicitly.',
    'Repositories translate sql.ErrNoRows and constraint violations into domain errors like ErrNotFound and ErrConflict.',
    'Constructors return concrete types (*PostgresUsers); main wires them into services.',
    'Fakes must be faithful: same errors, concurrency-safe, and returning copies.',
    'Services own transactions across repositories, using a DBTX interface or a WithTx helper.',
  ],
  furtherReading: [
    { title: 'Go Code Review Comments: Interfaces', url: 'https://go.dev/wiki/CodeReviewComments#interfaces', kind: 'official' },
    { title: 'Effective Go: Interfaces and other types', url: 'https://go.dev/doc/effective_go#interfaces_and_types', kind: 'official' },
    { title: 'Go docs: Accessing relational databases', url: 'https://go.dev/doc/database/', kind: 'official' },
    { title: 'Martin Fowler: Repository (Patterns of Enterprise Application Architecture)', url: 'https://martinfowler.com/eaaCatalog/repository.html', kind: 'blog' },
  ],
  glossary: ['interface', 'implicit-implementation', 'accept-interfaces', 'dependency-injection', 'sentinel-error', 'httptest', 'sd-repository-pattern', 'test-double'],
  thinking: {
    model:
      'A repository is the border between your domain and your database. Inside the border the code speaks in users, orders and ErrNotFound; outside it speaks rows and SQLSTATE codes. The border is useful only if nothing from outside crosses it.',
    questions: [
      'What does the consumer actually need from storage, as a small set of methods?',
      'Who declares the interface: the service that uses it, or the package that implements it?',
      'Do any database types or errors leak through the methods?',
      'Does the fake behave like the real thing (same errors, safe for concurrent use, returns copies)?',
      'Who owns a transaction that spans several repositories?',
    ],
    approach: [
      'Write the service first and declare the few storage methods it calls as an interface in its package.',
      'Implement that interface with a concrete Postgres type whose constructor returns the concrete type.',
      'Translate ErrNoRows and constraint violations into domain errors inside the implementation.',
      'Write an in-memory fake that returns the same errors, then test services against it.',
      'Test the real implementation against a real database, and let the service begin transactions and pass them down.',
    ],
    rulesOfThumb: [
      'Interfaces belong to the consumer; keep them as small as its needs.',
      'A fake that is easier to use than the real thing hides bugs; make it just as strict.',
      'Do not build a generic repository for every table; write the queries the domain needs.',
    ],
    misconceptions: [
      {
        myth: 'The repository pattern lets me switch databases easily.',
        reality: 'Rarely the main win; the real payoff is fast, focused tests and keeping SQL details in one place.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'errors-are-values'],
  },
}
